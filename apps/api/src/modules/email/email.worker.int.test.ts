import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { buildApp } from '../../app.js';
import type { AppConfig } from '../../config/env.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { emailOutbox } from '../../db/schema/index.js';
import { EmailQuotaError, type EmailDriver, type EmailMessage } from './email.drivers.js';
import { queueEmail } from './email.service.js';
import { processNextEmail, type EmailWorkerConfig } from './email.worker.js';

describe('email outbox', () => {
  let database: TestDatabase;
  let connection: DbConnection;

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
  });
  afterAll(async () => {
    await connection.close();
    await database.stop();
  });
  beforeEach(async () => {
    await connection.db.delete(emailOutbox);
  });

  const resendConfig = (overrides: Partial<EmailWorkerConfig> = {}): EmailWorkerConfig => ({
    appEnv: 'production',
    appUrl: 'https://app.example.org',
    emailDriver: 'resend',
    emailAllowlist: [],
    ...overrides,
  });

  const recordingDriver = (): EmailDriver & { sent: EmailMessage[] } => {
    const sent: EmailMessage[] = [];
    return {
      sent,
      send: (message) => {
        sent.push(message);
        return Promise.resolve();
      },
    };
  };

  const failingDriver = (message = 'provider down'): EmailDriver & { calls: number } => {
    const driver = {
      calls: 0,
      send: () => {
        driver.calls += 1;
        return Promise.reject(new Error(message));
      },
    };
    return driver;
  };

  const quotaDriver = (): EmailDriver & { calls: number } => {
    const driver = {
      calls: 0,
      send: () => {
        driver.calls += 1;
        return Promise.reject(
          new EmailQuotaError(
            'Resend answered 429: You have reached your daily email sending quota.',
          ),
        );
      },
    };
    return driver;
  };

  const queueInvite = (to = 'maria@example.org', token = 'RAWTOKEN') =>
    connection.db.transaction((tx) =>
      queueEmail(tx, { to, template: 'invite', payload: { token, recipientName: 'Maria' } }),
    );

  const onlyRow = async () => {
    const rows = await connection.db.select().from(emailOutbox);
    expect(rows).toHaveLength(1);
    return rows[0]!;
  };

  const at = (iso: string) => () => new Date(iso);

  describe('queueEmail', () => {
    it('inserts a queued row in the caller transaction', async () => {
      await queueInvite();
      const row = await onlyRow();
      expect(row).toMatchObject({
        toEmail: 'maria@example.org',
        template: 'invite',
        status: 'queued',
        attempts: 0,
        payload: { token: 'RAWTOKEN', recipientName: 'Maria' },
      });
    });

    it('leaves nothing behind when the caller transaction rolls back', async () => {
      await expect(
        connection.db.transaction(async (tx) => {
          await queueEmail(tx, {
            to: 'a@b.com',
            template: 'password_reset',
            payload: { token: 't' },
          });
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      expect(await connection.db.select().from(emailOutbox)).toHaveLength(0);
    });
  });

  describe('processNextEmail', () => {
    it('sends the rendered email and removes the token after a resend delivery', async () => {
      await queueInvite();
      const driver = recordingDriver();
      const handled = await processNextEmail(connection.db, {
        config: resendConfig(),
        driver,
        now: at('2026-11-24T12:00:00Z'),
      });
      expect(handled).toBe(true);
      expect(driver.sent).toHaveLength(1);
      expect(driver.sent[0]!.to).toBe('maria@example.org');
      expect(driver.sent[0]!.text).toContain('https://app.example.org/convite#token=RAWTOKEN');
      const row = await onlyRow();
      expect(row.status).toBe('sent');
      expect(row.attempts).toBe(1);
      expect(row.sentAt).toEqual(new Date('2026-11-24T12:00:00Z'));
      expect(row.error).toBeNull();
      expect(row.payload).toEqual({ recipientName: 'Maria' });
    });

    it('returns false when nothing is due', async () => {
      const driver = recordingDriver();
      expect(await processNextEmail(connection.db, { config: resendConfig(), driver })).toBe(false);
    });

    it('keeps the payload with the log driver, so E2E can read the link', async () => {
      await queueInvite();
      const driver = recordingDriver();
      await processNextEmail(connection.db, {
        config: resendConfig({ appEnv: 'test', emailDriver: 'log' }),
        driver,
      });
      const row = await onlyRow();
      expect(row.status).toBe('sent');
      expect(row.payload).toEqual({ token: 'RAWTOKEN', recipientName: 'Maria' });
    });

    it('suppresses a recipient outside the allowlist, sends nothing and removes the token', async () => {
      await queueInvite('stranger@example.org');
      const driver = recordingDriver();
      await processNextEmail(connection.db, {
        config: resendConfig({ appEnv: 'staging', emailAllowlist: ['team@example.org'] }),
        driver,
      });
      expect(driver.sent).toHaveLength(0);
      const row = await onlyRow();
      expect(row.status).toBe('suppressed');
      expect(row.sentAt).toBeNull();
      expect(row.payload).toEqual({ recipientName: 'Maria' });
    });

    it('sends to an allowlisted recipient outside production', async () => {
      await queueInvite('team@example.org');
      const driver = recordingDriver();
      await processNextEmail(connection.db, {
        config: resendConfig({ appEnv: 'staging', emailAllowlist: ['team@example.org'] }),
        driver,
      });
      expect(driver.sent).toHaveLength(1);
      expect((await onlyRow()).status).toBe('sent');
    });

    it('keeps the row queued with a backoff after a failed attempt', async () => {
      await queueInvite();
      const driver = failingDriver();
      await processNextEmail(connection.db, {
        config: resendConfig(),
        driver,
        now: at('2026-11-24T12:00:00Z'),
      });
      const row = await onlyRow();
      expect(row.status).toBe('queued');
      expect(row.attempts).toBe(1);
      expect(row.error).toContain('provider down');
      expect(row.nextAttemptAt).toEqual(new Date('2026-11-24T12:00:30Z'));
      expect(row.payload).toMatchObject({ token: 'RAWTOKEN' });
    });

    it('does not pick a row before its next attempt time', async () => {
      await queueInvite();
      const driver = failingDriver();
      const config = resendConfig();
      await processNextEmail(connection.db, { config, driver, now: at('2026-11-24T12:00:00Z') });
      const early = await processNextEmail(connection.db, {
        config,
        driver,
        now: at('2026-11-24T12:00:29Z'),
      });
      expect(early).toBe(false);
      expect(driver.calls).toBe(1);
      const due = await processNextEmail(connection.db, {
        config,
        driver,
        now: at('2026-11-24T12:00:30Z'),
      });
      expect(due).toBe(true);
      expect(driver.calls).toBe(2);
    });

    it('recovers when a later attempt succeeds', async () => {
      await queueInvite();
      const config = resendConfig();
      await processNextEmail(connection.db, {
        config,
        driver: failingDriver(),
        now: at('2026-11-24T12:00:00Z'),
      });
      const driver = recordingDriver();
      await processNextEmail(connection.db, { config, driver, now: at('2026-11-24T12:01:00Z') });
      const row = await onlyRow();
      expect(row).toMatchObject({ status: 'sent', attempts: 2 });
      expect(row.payload).toEqual({ recipientName: 'Maria' });
    });

    it('marks the row failed after five attempts, keeps the error and removes the token', async () => {
      await queueInvite();
      const driver = failingDriver('smtp 550');
      const config = resendConfig();
      let clock = new Date('2026-11-24T12:00:00Z').getTime();
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        const handled = await processNextEmail(connection.db, {
          config,
          driver,
          now: () => new Date(clock),
        });
        expect(handled).toBe(true);
        clock += 24 * 60 * 60 * 1000;
      }
      expect(driver.calls).toBe(5);
      const row = await onlyRow();
      expect(row.status).toBe('failed');
      expect(row.attempts).toBe(5);
      expect(row.error).toContain('smtp 550');
      expect(row.payload).toEqual({ recipientName: 'Maria' });
      expect(
        await processNextEmail(connection.db, { config, driver, now: () => new Date(clock) }),
      ).toBe(false);
    });

    describe('daily quota answer', () => {
      it('postpones the row to after the reset without using an attempt', async () => {
        await queueInvite();
        const driver = quotaDriver();
        await processNextEmail(connection.db, {
          config: resendConfig(),
          driver,
          now: at('2026-11-24T15:00:00Z'),
        });
        const row = await onlyRow();
        expect(row.status).toBe('queued');
        expect(row.attempts).toBe(0);
        expect(row.error).toContain('daily email sending quota');
        expect(row.nextAttemptAt).toEqual(new Date('2026-11-25T00:01:00Z'));
        expect(row.payload).toMatchObject({ token: 'RAWTOKEN' });
      });

      it('keeps the attempts already used by earlier ordinary failures', async () => {
        await queueInvite();
        const config = resendConfig();
        await processNextEmail(connection.db, {
          config,
          driver: failingDriver(),
          now: at('2026-11-24T15:00:00Z'),
        });
        await processNextEmail(connection.db, {
          config,
          driver: quotaDriver(),
          now: at('2026-11-24T15:01:00Z'),
        });
        const row = await onlyRow();
        expect(row).toMatchObject({ status: 'queued', attempts: 1 });
        expect(row.nextAttemptAt).toEqual(new Date('2026-11-25T00:01:00Z'));
      });

      it('postpones every due row with one provider call, so the queue stops asking', async () => {
        await queueInvite('a@example.org');
        await queueInvite('b@example.org');
        await queueInvite('c@example.org');
        const driver = quotaDriver();
        const config = resendConfig();
        const first = await processNextEmail(connection.db, {
          config,
          driver,
          now: at('2026-11-24T15:00:00Z'),
        });
        const second = await processNextEmail(connection.db, {
          config,
          driver,
          now: at('2026-11-24T15:00:01Z'),
        });
        expect(first).toBe(true);
        expect(second).toBe(false);
        expect(driver.calls).toBe(1);
        const rows = await connection.db.select().from(emailOutbox);
        expect(rows).toHaveLength(3);
        for (const row of rows) {
          expect(row).toMatchObject({ status: 'queued', attempts: 0 });
          expect(row.nextAttemptAt).toEqual(new Date('2026-11-25T00:01:00Z'));
        }
      });

      it('never fails the row, however many days the quota stays used up', async () => {
        await queueInvite();
        const driver = quotaDriver();
        const config = resendConfig();
        let clock = new Date('2026-11-24T15:00:00Z').getTime();
        for (let day = 1; day <= 8; day += 1) {
          expect(
            await processNextEmail(connection.db, { config, driver, now: () => new Date(clock) }),
          ).toBe(true);
          clock += 24 * 60 * 60 * 1000;
        }
        expect(driver.calls).toBe(8);
        expect(await onlyRow()).toMatchObject({ status: 'queued', attempts: 0 });
      });

      it('sends after the reset', async () => {
        await queueInvite();
        const config = resendConfig();
        await processNextEmail(connection.db, {
          config,
          driver: quotaDriver(),
          now: at('2026-11-24T15:00:00Z'),
        });
        const driver = recordingDriver();
        expect(
          await processNextEmail(connection.db, {
            config,
            driver,
            now: at('2026-11-25T00:00:59Z'),
          }),
        ).toBe(false);
        await processNextEmail(connection.db, { config, driver, now: at('2026-11-25T00:01:00Z') });
        const row = await onlyRow();
        expect(driver.sent).toHaveLength(1);
        expect(row).toMatchObject({ status: 'sent', attempts: 1, error: null });
        expect(row.payload).toEqual({ recipientName: 'Maria' });
      });
    });

    it('fails at once, without retrying, a row it can never render', async () => {
      await connection.db.insert(emailOutbox).values({
        toEmail: 'a@b.com',
        template: 'invite',
        payload: { nothing: true },
      });
      const driver = recordingDriver();
      await processNextEmail(connection.db, { config: resendConfig(), driver });
      expect(driver.sent).toHaveLength(0);
      expect((await onlyRow()).status).toBe('failed');
    });

    it('skips rows another worker has locked and never sends one twice', async () => {
      await queueInvite('one@example.org');
      await queueInvite('two@example.org');
      const [locked] = await connection.db
        .select({ id: emailOutbox.id })
        .from(emailOutbox)
        .where(eq(emailOutbox.toEmail, 'one@example.org'));

      // A second connection holds a row lock, as a competing worker would.
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const other = createDb(database.url);
      let acquired!: () => void;
      const lockTaken = new Promise<void>((resolve) => (acquired = resolve));
      const holder = other.db.transaction(async (tx) => {
        await tx.execute(sql`select id from email_outbox where id = ${locked!.id} for update`);
        acquired();
        await held;
      });
      await lockTaken;

      const driver = recordingDriver();
      const config = resendConfig();
      await Promise.all([
        processNextEmail(connection.db, { config, driver }),
        processNextEmail(connection.db, { config, driver }),
      ]);
      expect(driver.sent.map((message) => message.to)).toEqual(['two@example.org']);

      release();
      await holder;
      await other.close();

      await processNextEmail(connection.db, { config, driver });
      expect(driver.sent.map((message) => message.to).sort()).toEqual([
        'one@example.org',
        'two@example.org',
      ]);
    });

    it('lets two concurrent workers share the queue without double sends', async () => {
      for (let n = 0; n < 6; n += 1) await queueInvite(`user${n}@example.org`);
      const driver = recordingDriver();
      const slow: EmailDriver = {
        send: async (message) => {
          await new Promise((resolve) => setTimeout(resolve, 20));
          await driver.send(message);
        },
      };
      const config = resendConfig();
      const work = async () => {
        while (await processNextEmail(connection.db, { config, driver: slow })) {
          /* keep draining */
        }
      };
      await Promise.all([work(), work()]);
      expect(driver.sent).toHaveLength(6);
      expect(new Set(driver.sent.map((message) => message.id)).size).toBe(6);
    });
  });

  describe('attendance_monthly payload (M6-D21)', () => {
    const payload = {
      month: '2026-11',
      threshold: 60,
      minDays: 3,
      totals: {
        athletes: 1,
        belowThreshold: 1,
        present: 1,
        absent: 3,
        excused: 0,
        expectedDays: 4,
      },
      athletes: [
        {
          fullName: 'Maria Atleta',
          groups: [{ id: '0d6a2f4e-1111-4a5b-8c9d-000000000014', name: 'Sub-14' }],
          percentage: 25,
          present: 1,
          expectedDays: 4,
          excused: 0,
          belowThreshold: true,
        },
      ],
      pendingJustifications: 0,
    };

    const queueReport = () =>
      queueEmail(connection.db, {
        to: 'gestao@example.org',
        template: 'attendance_monthly',
        payload,
      });

    it.each<[string, Partial<EmailWorkerConfig>]>([
      ['resend', {}],
      ['log', { appEnv: 'test', emailDriver: 'log' }],
    ])('is replaced by the month once delivered (%s driver)', async (_name, overrides) => {
      await queueReport();
      const driver = recordingDriver();
      await processNextEmail(connection.db, { config: resendConfig(overrides), driver });

      expect(driver.sent[0]!.text).toContain('Maria Atleta');
      expect(driver.sent[0]!.text).toContain('https://app.example.org/frequencia?month=2026-11');
      const row = await onlyRow();
      expect(row.status).toBe('sent');
      expect(row.payload).toEqual({ month: '2026-11' });
    });

    it('stays whole while retrying, every try sends the report, and a final failure trims it', async () => {
      await queueReport();
      const sent: EmailMessage[] = [];
      const driver: EmailDriver = {
        send: (message) => {
          sent.push(message);
          return Promise.reject(new Error('smtp 550'));
        },
      };
      let clock = new Date('2026-12-06T10:00:00Z').getTime();
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await processNextEmail(connection.db, {
          config: resendConfig(),
          driver,
          now: () => new Date(clock),
        });
        const row = await onlyRow();
        expect(row.payload).toEqual(attempt < 5 ? payload : { month: '2026-11' });
        expect(row.error).not.toContain('Maria');
        clock += 24 * 60 * 60 * 1000;
      }
      expect((await onlyRow()).status).toBe('failed');
      expect(sent).toHaveLength(5);
      expect(sent.every((message) => message.text === sent[0]!.text)).toBe(true);
      expect(sent[0]!.text).toContain('Maria Atleta');
    });

    it('is trimmed when the recipient is suppressed', async () => {
      await queueReport();
      const driver = recordingDriver();
      await processNextEmail(connection.db, {
        config: resendConfig({ appEnv: 'staging' }),
        driver,
      });
      expect(driver.sent).toHaveLength(0);
      const row = await onlyRow();
      expect(row.status).toBe('suppressed');
      expect(row.payload).toEqual({ month: '2026-11' });
    });

    it('is trimmed when it can never be rendered, with no value in the error', async () => {
      await connection.db.insert(emailOutbox).values({
        toEmail: 'gestao@example.org',
        template: 'attendance_monthly',
        payload: { month: '2026-11', athletes: [{ fullName: 'Maria Atleta' }] },
      });
      await processNextEmail(connection.db, { config: resendConfig(), driver: recordingDriver() });
      const row = await onlyRow();
      expect(row.status).toBe('failed');
      expect(row.payload).toEqual({ month: '2026-11' });
      expect(row.error).toBe('Invalid payload for template attendance_monthly');
    });
  });

  describe('a lost attendance_monthly email is logged (DEV-202)', () => {
    const payload = {
      month: '2026-11',
      threshold: 60,
      minDays: 3,
      totals: {
        athletes: 1,
        belowThreshold: 1,
        present: 1,
        absent: 3,
        excused: 0,
        expectedDays: 4,
      },
      athletes: [
        {
          fullName: 'Maria Atleta',
          groups: [{ id: '0d6a2f4e-1111-4a5b-8c9d-000000000014', name: 'Sub-14' }],
          percentage: 25,
          present: 1,
          expectedDays: 4,
          excused: 0,
          belowThreshold: true,
        },
      ],
      pendingJustifications: 0,
    };
    const lost = { template: 'attendance_monthly', month: '2026-11' };
    const spyLog = () => ({ error: vi.fn(), warn: vi.fn() });
    const queueReport = () =>
      queueEmail(connection.db, {
        to: 'gestao@example.org',
        template: 'attendance_monthly',
        payload,
      });
    const everything = (log: ReturnType<typeof spyLog>) =>
      JSON.stringify([log.error.mock.calls, log.warn.mock.calls]);

    it('logs the template and the month once, on the final failure only', async () => {
      await queueReport();
      const log = spyLog();
      const driver = failingDriver('smtp 550 gestao@example.org Maria Atleta');
      let clock = new Date('2026-12-06T10:00:00Z').getTime();
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await processNextEmail(connection.db, {
          config: resendConfig(),
          driver,
          log,
          now: () => new Date(clock),
        });
        expect(log.error).toHaveBeenCalledTimes(attempt < 5 ? 0 : 1);
        clock += 24 * 60 * 60 * 1000;
      }
      expect(log.error).toHaveBeenCalledWith(lost, expect.any(String));
      expect(log.warn).not.toHaveBeenCalled();
      expect(everything(log)).not.toMatch(/gestao|Maria|Sub-14|smtp/);
    });

    it('logs the template and the month when it can never be rendered', async () => {
      await connection.db.insert(emailOutbox).values({
        toEmail: 'gestao@example.org',
        template: 'attendance_monthly',
        payload: { month: '2026-11', athletes: [{ fullName: 'Maria Atleta' }] },
      });
      const log = spyLog();
      await processNextEmail(connection.db, {
        config: resendConfig(),
        driver: recordingDriver(),
        log,
      });
      expect(log.error).toHaveBeenCalledWith(lost, expect.any(String));
      expect(everything(log)).not.toMatch(/gestao|Maria/);
    });

    it('logs the template and the month when the recipient is suppressed', async () => {
      await queueReport();
      const log = spyLog();
      await processNextEmail(connection.db, {
        config: resendConfig({ appEnv: 'staging' }),
        driver: recordingDriver(),
        log,
      });
      expect(log.warn).toHaveBeenCalledTimes(1);
      expect(log.warn).toHaveBeenCalledWith(lost, expect.any(String));
      expect(log.error).not.toHaveBeenCalled();
      expect(everything(log)).not.toMatch(/gestao|Maria|Sub-14/);
    });

    it('logs nothing for other templates', async () => {
      await queueInvite();
      const log = spyLog();
      await processNextEmail(connection.db, {
        config: resendConfig({ appEnv: 'staging' }),
        driver: recordingDriver(),
        log,
      });
      expect((await onlyRow()).status).toBe('suppressed');
      expect(everything(log)).toBe('[[],[]]');
    });
  });

  describe('worker in the app', () => {
    const appConfig = (overrides: Partial<AppConfig> = {}) => testConfig(database.url, overrides);

    it('sends queued emails on its own and stops cleanly when the app closes', async () => {
      const driver = recordingDriver();
      const app = await buildApp({
        config: appConfig(),
        db: connection.db,
        email: { driver, intervalMs: 25 },
      });
      await app.ready();
      await queueInvite();
      await vi.waitFor(async () => expect((await onlyRow()).status).toBe('sent'), {
        timeout: 5000,
      });
      expect(driver.sent).toHaveLength(1);

      await app.close();
      await queueInvite('later@example.org');
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(driver.sent).toHaveLength(1);
    });

    it('does not let an in-flight send outlive app.close', async () => {
      let started = false;
      let finished = false;
      const slow: EmailDriver = {
        send: async () => {
          started = true;
          await new Promise((resolve) => setTimeout(resolve, 150));
          finished = true;
        },
      };
      await queueInvite();
      const app = await buildApp({
        config: appConfig(),
        db: connection.db,
        email: { driver: slow, intervalMs: 10 },
      });
      await app.ready();
      await vi.waitFor(() => expect(started).toBe(true), { timeout: 5000 });
      expect(finished).toBe(false);
      await app.close();
      expect(finished).toBe(true);
    });

    it('keeps polling after a tick fails', async () => {
      const driver = recordingDriver();
      const broken = Object.create(connection.db) as typeof connection.db;
      const spy = vi.spyOn(broken, 'transaction').mockRejectedValueOnce(new Error('db down'));
      const app = await buildApp({
        config: appConfig(),
        db: broken,
        email: { driver, intervalMs: 25 },
      });
      await app.ready();
      await queueInvite();
      await vi.waitFor(() => expect(driver.sent).toHaveLength(1), { timeout: 5000 });
      expect(spy).toHaveBeenCalled();
      await app.close();
    });
  });
});
