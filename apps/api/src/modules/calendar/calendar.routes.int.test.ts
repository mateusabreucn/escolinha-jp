import { createHash, randomBytes } from 'node:crypto';
import { Writable } from 'node:stream';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  auditLogs,
  calendarFeedTokens,
  eventParticipations,
  events,
  users,
} from '../../db/schema/index.js';

// ICS feed of open events (M7 spec §5, M7-D13).

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

/** 12:00 in Rio Verde on Tue 8 December 2026. */
const NOW = new Date('2026-12-08T15:00:00Z');
const DAY = 24 * 60 * 60_000;
const COOKIE = 'jp_session';
const f = feedbackFixtures(db, () => app, 'calendar');
const { caller } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => NOW });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

/** A fresh client address, so the per-IP limit of one test never reaches another. */
let ipCounter = 0;
const nextIp = () => `10.20.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;

function own(method: 'GET' | 'POST' | 'DELETE', who: Caller | null, target = app) {
  return target.inject({
    method,
    url: '/api/me/calendar-feed',
    headers: { origin: TEST_APP_URL },
    cookies: who ? { [COOKIE]: who.cookie } : {},
  });
}

const feed = (token: string, remoteAddress = nextIp()) =>
  app.inject({
    method: 'GET',
    url: `/api/calendar/feed.ics?token=${encodeURIComponent(token)}`,
    remoteAddress,
  });

async function createLink(who: Caller): Promise<string> {
  const response = await own('POST', who);
  expect(response.statusCode).toBe(201);
  return new URL(response.json<{ url: string }>().url).searchParams.get('token')!;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const rowOf = async (who: Caller) =>
  (
    await db().select().from(calendarFeedTokens).where(eq(calendarFeedTokens.userId, who.userId))
  )[0];
const auditOf = (who: Caller) =>
  db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'calendar_feed'), eq(auditLogs.entityId, who.userId)));

async function insertEvent(values: Partial<typeof events.$inferInsert> = {}): Promise<string> {
  const creator = await caller(['management']);
  const [row] = await db()
    .insert(events)
    .values({
      title: 'Festival de Natal',
      type: 'social',
      access: 'open',
      startsAt: new Date('2026-12-12T11:00:00Z'),
      endsAt: new Date('2026-12-12T15:00:00Z'),
      createdBy: creator.userId,
      ...values,
    })
    .returning({ id: events.id });
  return row!.id;
}

/** The unfolded lines of the VEVENT of one event, or null when the feed does not have it. */
function entryOf(ics: string, eventId: string): string[] | null {
  const blocks = ics.replace(/\r\n /g, '').split('BEGIN:VEVENT\r\n').slice(1);
  const block = blocks.find((part) => part.includes(`UID:${eventId}@escolinha-jp\r\n`));
  return block?.split('\r\nEND:VEVENT\r\n')[0]!.split('\r\n').filter(Boolean) ?? null;
}

describe('/me/calendar-feed', () => {
  it('answers 401 without a session and changes nothing', async () => {
    const before = await db().select().from(calendarFeedTokens);
    for (const method of ['GET', 'POST', 'DELETE'] as const) {
      expect((await own(method, null)).statusCode).toBe(401);
    }
    expect(await db().select().from(calendarFeedTokens)).toEqual(before);
  });

  it('refuses a change from another origin', async () => {
    const who = await caller();
    const response = await app.inject({
      method: 'POST',
      url: '/api/me/calendar-feed',
      headers: { origin: 'https://evil.example' },
      cookies: { [COOKIE]: who.cookie },
    });
    expect(response.statusCode).toBe(403);
    expect(await rowOf(who)).toBeUndefined();
  });

  it('is inactive until the user asks for a link', async () => {
    const response = await own('GET', await caller());
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ active: false, createdAt: null });
  });

  it('returns the URL once and stores only the SHA-256 of the token', async () => {
    const who = await caller();
    const created = await own('POST', who);
    expect(created.statusCode).toBe(201);
    expect(created.headers['cache-control']).toBe('no-store');
    const { url } = created.json<{ url: string }>();
    const prefix = `${TEST_APP_URL}/api/calendar/feed.ics?token=`;
    expect(url.startsWith(prefix)).toBe(true);
    const token = url.slice(prefix.length);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const row = await rowOf(who);
    expect(row).toEqual({ userId: who.userId, tokenHash: sha256(token), createdAt: NOW });

    const status = await own('GET', who);
    expect(status.json()).toEqual({ active: true, createdAt: NOW.toISOString() });
    expect(status.body).not.toContain(token);

    const [audit, ...more] = await auditOf(who);
    expect(more).toHaveLength(0);
    expect(audit).toMatchObject({ action: 'calendar_feed.create', actorUserId: who.userId });
    const written = JSON.stringify(audit);
    expect(written).not.toContain(token);
    expect(written).not.toContain(sha256(token));
  });

  it('kills the old link at once when it is replaced', async () => {
    const who = await caller();
    const first = await createLink(who);
    expect((await feed(first)).statusCode).toBe(200);
    const second = await createLink(who);
    expect(second).not.toBe(first);
    expect((await feed(first)).statusCode).toBe(404);
    expect((await feed(second)).statusCode).toBe(200);
    expect((await rowOf(who))?.tokenHash).toBe(sha256(second));
  });

  it('disables the link, only for the caller, and audits it once', async () => {
    const who = await caller();
    const other = await caller();
    const token = await createLink(who);
    const otherToken = await createLink(other);

    expect((await own('DELETE', who)).statusCode).toBe(204);
    expect(await rowOf(who)).toBeUndefined();
    expect((await feed(token)).statusCode).toBe(404);
    expect((await feed(otherToken)).statusCode).toBe(200);
    expect((await own('DELETE', who)).statusCode).toBe(204);

    expect((await auditOf(who)).map((row) => row.action).sort()).toEqual([
      'calendar_feed.create',
      'calendar_feed.revoke',
    ]);
  });

  it('is open to every kind of user', async () => {
    const athlete = await f.athleteCaller();
    for (const who of [athlete, await f.guardianOf(athlete.athleteId), await caller(['coach'])]) {
      expect((await feed(await createLink(who))).statusCode).toBe(200);
    }
  });
});

describe('GET /calendar/feed.ics', () => {
  it('needs no session and sends the calendar with the headers of M7-D13', async () => {
    const response = await feed(await createLink(await caller()));
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('text/calendar; charset=utf-8');
    expect(response.headers['cache-control']).toBe('private, max-age=900');
    expect(response.headers['x-robots-tag']).toBe('noindex');
    expect(response.body.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
  });

  it('answers the same 404 for an unknown token and a user who may not use it', async () => {
    const inactive = await caller();
    const invited = await caller();
    const deleted = await caller();
    const tokens = [
      await createLink(inactive),
      await createLink(invited),
      await createLink(deleted),
    ];
    await db().update(users).set({ status: 'inactive' }).where(eq(users.id, inactive.userId));
    await db().update(users).set({ status: 'invited' }).where(eq(users.id, invited.userId));
    await db().update(users).set({ deletedAt: NOW }).where(eq(users.id, deleted.userId));

    const unknown = await feed(randomBytes(32).toString('base64url'));
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toEqual({ error: { code: 'not_found', message: 'Não encontrado.' } });
    const rest = [
      ...(await Promise.all(tokens.map((token) => feed(token)))),
      await feed(''),
      await feed('x'.repeat(5000)),
      await app.inject({ url: '/api/calendar/feed.ics', remoteAddress: nextIp() }),
      await app.inject({ url: '/api/calendar/feed.ics?token=a&token=b', remoteAddress: nextIp() }),
    ];
    for (const response of rest) {
      expect(response.statusCode).toBe(404);
      expect(response.body).toBe(unknown.body);
      expect(response.headers['content-type']).toBe(unknown.headers['content-type']);
    }
  });

  it('holds the open events from 30 days ago to 365 days ahead, and nothing else', async () => {
    const at = (offset: number) => ({
      startsAt: new Date(NOW.getTime() + offset),
      endsAt: new Date(NOW.getTime() + offset + 60_000),
    });
    const inside = [
      await insertEvent(),
      await insertEvent(at(-30 * DAY + 60_000)),
      await insertEvent(at(365 * DAY - 60_000)),
    ];
    const outside = [
      await insertEvent(at(-31 * DAY)),
      await insertEvent(at(366 * DAY)),
      await insertEvent({ access: 'exclusive' }),
    ];
    const athlete = await f.athleteCaller();
    // A participation never brings an exclusive event into the feed.
    await db().insert(eventParticipations).values({
      eventId: outside[2]!,
      athleteId: athlete.athleteId,
      origin: 'convoked',
      addedBy: athlete.userId,
    });
    const { body } = await feed(await createLink(athlete));
    for (const id of inside) expect(entryOf(body, id)).not.toBeNull();
    for (const id of outside) expect(entryOf(body, id)).toBeNull();
  });

  it('keeps a cancelled event as STATUS:CANCELLED and drops one that turned exclusive', async () => {
    const who = await caller(['management']);
    const cancelled = await insertEvent({
      cancelledAt: NOW,
      cancelledBy: who.userId,
      cancelReason: 'Chuva forte na pista',
    });
    const turned = await insertEvent();
    const token = await createLink(who);
    expect(entryOf((await feed(token)).body, turned)).not.toBeNull();
    await db().update(events).set({ access: 'exclusive' }).where(eq(events.id, turned));

    const { body } = await feed(token);
    expect(entryOf(body, cancelled)).toContain('STATUS:CANCELLED');
    expect(body).not.toContain('Chuva');
    expect(entryOf(body, turned)).toBeNull();
  });

  it('never carries the description, participants or answers', async () => {
    const athlete = await f.athleteCaller();
    const id = await insertEvent({
      description: 'SEGREDO-DESCRICAO',
      organizerName: 'ORGANIZADOR',
      type: 'external_competition',
      infoUrl: 'https://info.example.org/x',
      locationText: 'Pista; setor A, portão 2',
      city: 'Rio Verde',
      state: 'GO',
    });
    await db().insert(eventParticipations).values({
      eventId: id,
      athleteId: athlete.athleteId,
      origin: 'joined',
      rsvp: 'yes',
      addedBy: athlete.userId,
    });
    const { body } = await feed(await createLink(athlete));
    const entry = entryOf(body, id)!;
    expect(entry.map((line) => line.split(':')[0])).toEqual([
      'UID',
      'DTSTAMP',
      'DTSTART',
      'DTEND',
      'SUMMARY',
      'LOCATION',
      'URL',
      'STATUS',
      'LAST-MODIFIED',
    ]);
    expect(entry).toContain('DTSTART:20261212T110000Z');
    expect(entry).toContain('DTEND:20261212T150000Z');
    expect(entry).toContain('LOCATION:Pista\\; setor A\\, portão 2\\, Rio Verde\\, GO');
    expect(entry).toContain(`URL:${TEST_APP_URL}/eventos/${id}`);
    for (const secret of ['SEGREDO', 'ORGANIZADOR', 'info.example.org', 'Pessoa calendar']) {
      expect(body).not.toContain(secret);
    }
  });

  it('keeps a hostile title inside its own SUMMARY line', async () => {
    const id = await insertEvent({
      title: `Treino\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:falso ${'ç'.repeat(100)}`,
    });
    const { body } = await feed(await createLink(await caller()));
    for (const line of body.split('\r\n')) {
      expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    }
    expect(body.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    const entry = entryOf(body, id)!;
    expect(entry.filter((line) => line.startsWith('SUMMARY:'))).toEqual([
      `SUMMARY:Treino\\nEND:VEVENT\\nBEGIN:VEVENT\\nSUMMARY:falso ${'ç'.repeat(100)}`,
    ]);
  });

  it('answers 429 after 60 requests in a minute from one address', async () => {
    const token = await createLink(await caller());
    const ip = nextIp();
    for (let i = 0; i < 60; i += 1) {
      // Guesses and real reads share the count.
      expect((await feed(i % 2 === 0 ? token : 'guess', ip)).statusCode).toBe(i % 2 ? 404 : 200);
    }
    const limited = await feed(token, ip);
    expect(limited.statusCode).toBe(429);
    expect(limited.json<{ error: { code: string } }>().error.code).toBe('rate_limited');
    expect(limited.body).not.toContain('VCALENDAR');
    expect((await feed(token)).statusCode).toBe(200);
  });

  it('never writes the token to the log: 200, 404, 429 and 500, at trace level', async () => {
    const lines: string[] = [];
    const logStream = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });
    const logged = createDb(database.url);
    const loggedApp = await buildApp({
      config: testConfig(database.url, { logLevel: 'trace' }),
      db: logged.db,
      logStream,
      now: () => NOW,
    });
    try {
      const who = await caller();
      const created = await own('POST', who, loggedApp);
      const token = new URL(created.json<{ url: string }>().url).searchParams.get('token')!;
      const unknown = randomBytes(32).toString('base64url');
      const get = (value: string, path = '/api/calendar/feed.ics') =>
        loggedApp.inject({ url: `${path}?token=${value}`, remoteAddress: '10.99.0.1' });

      expect((await get(token)).statusCode).toBe(200);
      expect((await get(unknown)).statusCode).toBe(404);
      expect((await get(token, '/api/calendar/feed.ics/')).statusCode).toBe(404);
      for (let i = 0; i < 58; i += 1) await get(unknown);
      expect((await get(token)).statusCode).toBe(429);

      // The database goes away: the error path logs the failure.
      await logged.close();
      const failed = await loggedApp.inject({
        url: `/api/calendar/feed.ics?token=${token}`,
        remoteAddress: '10.99.0.2',
      });
      expect(failed.statusCode).toBe(500);

      const log = lines.join('');
      // The requests were logged, so the checks below look at real output.
      expect(log).toContain('/api/calendar/feed.ics');
      expect(log).toContain('request failed');
      for (const secret of [token, unknown, sha256(token), 'token=']) {
        expect(log).not.toContain(secret);
      }
    } finally {
      await loggedApp.close();
      await logged.close();
    }
  });
});
