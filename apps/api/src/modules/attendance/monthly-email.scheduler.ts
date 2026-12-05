import fp from 'fastify-plugin';
import { schedule } from 'node-cron';
import type { Db } from '../../db/client.js';
import { MONTHLY_ATTENDANCE_JOB, runMonthlyAttendanceEmail } from './monthly-email.service.js';

// The scheduler inside the API process (system spec §5.2, M6-D22).

/** Day 6 at 07:00. */
export const MONTHLY_SCHEDULE = '0 7 6 * *';
/** The catch-up, for a server that was down or a run that failed. */
export const HOURLY_SCHEDULE = '0 * * * *';
export const SCHEDULE_TIME_ZONE = 'America/Sao_Paulo';

export interface CronJob {
  stop(): void | Promise<void>;
}

/** What the scheduler needs from a cron library; tests inject a fake and fire the ticks. */
export interface CronEngine {
  schedule(expression: string, timeZone: string, task: () => Promise<void>): CronJob;
}

export interface SchedulerLogger {
  warn(data: object, message: string): void;
  error(data: object, message: string): void;
}

export function nodeCronEngine(log: SchedulerLogger): CronEngine {
  // Without a logger node-cron writes to the console. Its errors are logged as fixed text only.
  const logger = {
    info: () => undefined,
    debug: () => undefined,
    warn: (message: string) => log.warn({}, message),
    error: () => log.error({}, 'cron task error'),
  };
  return {
    schedule(expression, timeZone, task) {
      const job = schedule(expression, () => task(), { timezone: timeZone, logger });
      return { stop: () => job.destroy() };
    },
  };
}

export interface MonthlyEmailScheduler {
  /** Resolves when every run started so far has ended. */
  idle(): Promise<void>;
  /** Stops both schedules and waits for the run in flight, so nothing runs after the app closed. */
  stop(): Promise<void>;
}

/**
 * Calls `run` now (the startup catch-up), on day 6 at 07:00 and every hour. Runs never overlap in
 * this process, and a failed one is logged and retried by the next tick: it never ends the process.
 */
export function startMonthlyEmailScheduler({
  cron,
  run,
  log,
}: {
  cron: CronEngine;
  run: () => Promise<unknown>;
  log: SchedulerLogger;
}): MonthlyEmailScheduler {
  let stopped = false;
  let running: Promise<void> = Promise.resolve();

  const attempt = async (): Promise<void> => {
    try {
      await run();
    } catch (error) {
      // A query error carries its parameters (athletes' names, the address): log only its kind.
      const code = (error as { cause?: { code?: unknown } } | undefined)?.cause?.code;
      log.error(
        {
          job: MONTHLY_ATTENDANCE_JOB,
          kind: error instanceof Error ? error.name : typeof error,
          code: typeof code === 'string' ? code : undefined,
        },
        'scheduled job failed',
      );
    }
  };
  const tick = (): Promise<void> => {
    if (!stopped) running = running.then(attempt);
    return running;
  };

  const jobs = [MONTHLY_SCHEDULE, HOURLY_SCHEDULE].map((expression) =>
    cron.schedule(expression, SCHEDULE_TIME_ZONE, tick),
  );
  void tick();

  return {
    idle: () => running,
    async stop() {
      stopped = true;
      for (const job of jobs) await job.stop();
      await running;
    },
  };
}

export interface MonthlyEmailPluginOptions {
  db: Db;
  /** `SCHEDULER_ENABLED`. */
  enabled: boolean;
  now: () => Date;
  /** Tests inject a fake; otherwise node-cron. */
  cron?: CronEngine | undefined;
}

/** Starts the scheduler when the app is ready and stops it when it closes. */
export const monthlyEmailPlugin = fp<MonthlyEmailPluginOptions>(
  (app, { db, enabled, now, cron }, done) => {
    let scheduler: MonthlyEmailScheduler | undefined;

    app.addHook('onReady', () => {
      if (!enabled) return;
      scheduler = startMonthlyEmailScheduler({
        cron: cron ?? nodeCronEngine(app.log),
        run: () => runMonthlyAttendanceEmail(db, { now, log: app.log }),
        log: app.log,
      });
    });
    app.addHook('onClose', async () => {
      await scheduler?.stop();
    });
    done();
  },
  { name: 'monthly-attendance-email' },
);
