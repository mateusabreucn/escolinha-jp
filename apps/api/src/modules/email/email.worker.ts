import { and, asc, eq, inArray, isNull, lte, or } from 'drizzle-orm';
import type { AppConfig } from '../../config/env.js';
import type { Db } from '../../db/client.js';
import { emailOutbox } from '../../db/schema/index.js';
import { EmailQuotaError, type EmailDriver } from './email.drivers.js';
import {
  isSuppressed,
  maxAttempts,
  nextQuotaResetAt,
  retryDelayMs,
  stripReport,
  stripToken,
} from './email.policy.js';
import { renderEmail } from './email.templates.js';

export type EmailWorkerConfig = Pick<
  AppConfig,
  'appEnv' | 'appUrl' | 'emailDriver' | 'emailAllowlist'
>;

export interface LostEmailLogger {
  warn(data: object, message: string): void;
  error(data: object, message: string): void;
}

export interface ProcessDeps {
  config: EmailWorkerConfig;
  driver: EmailDriver;
  now?: () => Date;
  /** Where a lost `attendance_monthly` email is reported (DEV-202). */
  log?: LostEmailLogger;
}

const pollIntervalMs = 5_000;
const maxErrorLength = 500;

function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : 'unknown error';
  return message.slice(0, maxErrorLength);
}

/**
 * What the row keeps once the email is delivered, suppressed or has failed for good. A report is
 * cut to its month with every driver (M6-D21). A token is removed, except with `log`, which keeps
 * the payload so the E2E test can read the link from the row (M3-D12).
 */
function donePayload(template: string, payload: unknown, driver: EmailWorkerConfig['emailDriver']) {
  if (template === 'attendance_monthly') return stripReport(payload);
  return driver === 'log' ? payload : stripToken(payload);
}

/**
 * An `attendance_monthly` email that failed for good or was suppressed is never sent again and its
 * report is cut to the month (M6-D21). Log it so someone can send the month again, with the
 * template and the month only: no address, no name, no payload.
 */
function logLostMonthly(
  log: LostEmailLogger | undefined,
  level: 'warn' | 'error',
  template: string,
  payload: unknown,
): void {
  if (template !== 'attendance_monthly') return;
  const month = (payload as { month?: unknown } | null)?.month;
  log?.[level](
    { template, month: typeof month === 'string' ? month : undefined },
    level === 'error'
      ? 'monthly attendance email failed for good'
      : 'monthly attendance email suppressed',
  );
}

/**
 * Takes the oldest due row (`FOR UPDATE SKIP LOCKED`, so parallel workers never share one), sends
 * it and records the outcome in the same transaction. Returns false when nothing was due.
 */
export async function processNextEmail(
  db: Db,
  { config, driver, now = () => new Date(), log }: ProcessDeps,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const moment = now();
    const [row] = await tx
      .select()
      .from(emailOutbox)
      .where(
        and(
          eq(emailOutbox.status, 'queued'),
          or(isNull(emailOutbox.nextAttemptAt), lte(emailOutbox.nextAttemptAt, moment)),
        ),
      )
      .orderBy(asc(emailOutbox.createdAt))
      .limit(1)
      .for('update', { skipLocked: true });
    if (!row) return false;

    const finalPayload = donePayload(row.template, row.payload, config.emailDriver);
    const attempts = row.attempts + 1;
    const update = (values: Partial<typeof emailOutbox.$inferInsert>) =>
      tx.update(emailOutbox).set(values).where(eq(emailOutbox.id, row.id));

    if (
      isSuppressed({
        appEnv: config.appEnv,
        driver: config.emailDriver,
        allowlist: config.emailAllowlist,
        to: row.toEmail,
      })
    ) {
      await update({ status: 'suppressed', payload: finalPayload, nextAttemptAt: null });
      logLostMonthly(log, 'warn', row.template, row.payload);
      return true;
    }

    let rendered;
    try {
      rendered = renderEmail(row.template, row.payload, config.appUrl);
    } catch (error) {
      // A row that can never be rendered would fail every retry: stop now.
      await update({
        status: 'failed',
        attempts,
        error: describeError(error),
        payload: finalPayload,
        nextAttemptAt: null,
      });
      logLostMonthly(log, 'error', row.template, row.payload);
      return true;
    }

    try {
      await driver.send({ id: row.id, to: row.toEmail, template: row.template, ...rendered });
    } catch (error) {
      const message = describeError(error);
      if (error instanceof EmailQuotaError) {
        // The day's quota is used up: no try is spent. This row and every other row due now wait for
        // the reset, so the queue stops asking the provider (and stays under its request limit).
        const resetAt = nextQuotaResetAt(moment);
        await update({ error: message, nextAttemptAt: resetAt });
        const dueIds = tx
          .select({ id: emailOutbox.id })
          .from(emailOutbox)
          .where(
            and(
              eq(emailOutbox.status, 'queued'),
              or(isNull(emailOutbox.nextAttemptAt), lte(emailOutbox.nextAttemptAt, moment)),
            ),
          )
          .for('update', { skipLocked: true });
        await tx
          .update(emailOutbox)
          .set({ nextAttemptAt: resetAt })
          .where(inArray(emailOutbox.id, dueIds));
        return true;
      }
      if (attempts >= maxAttempts) {
        await update({
          status: 'failed',
          attempts,
          error: message,
          payload: finalPayload,
          nextAttemptAt: null,
        });
        logLostMonthly(log, 'error', row.template, row.payload);
      } else {
        await update({
          attempts,
          error: message,
          nextAttemptAt: new Date(moment.getTime() + retryDelayMs(attempts)),
        });
      }
      return true;
    }
    await update({
      status: 'sent',
      attempts,
      sentAt: moment,
      error: null,
      payload: finalPayload,
      nextAttemptAt: null,
    });
    return true;
  });
}

export type EmailWorkerLogger = LostEmailLogger;

export interface EmailWorkerOptions extends ProcessDeps {
  db: Db;
  log: EmailWorkerLogger;
  intervalMs?: number;
}

export interface EmailWorker {
  /** Stops polling and waits for the send in flight, so nothing runs after the app closed. */
  stop(): Promise<void>;
}

/** Polls the outbox every `intervalMs` (5 s). Ticks never overlap and a failed tick never stops the loop. */
export function startEmailWorker({
  db,
  log,
  intervalMs = pollIntervalMs,
  ...deps
}: EmailWorkerOptions): EmailWorker {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> = Promise.resolve();

  const drain = async (): Promise<void> => {
    try {
      while (!stopped && (await processNextEmail(db, { ...deps, log }))) {
        // Keep going until nothing is due.
      }
    } catch (error) {
      // Query errors can carry parameters (the payload holds a token or a report): log only the kind
      // of failure.
      const code = (error as { cause?: { code?: unknown } }).cause?.code;
      log.error({ code: typeof code === 'string' ? code : undefined }, 'email worker tick failed');
    }
  };

  const schedule = (): void => {
    if (stopped) return;
    timer = setTimeout(() => {
      running = drain().finally(schedule);
    }, intervalMs);
  };
  schedule();

  return {
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
    },
  };
}
