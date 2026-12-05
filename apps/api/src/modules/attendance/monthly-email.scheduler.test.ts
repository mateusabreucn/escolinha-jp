import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HOURLY_SCHEDULE,
  MONTHLY_SCHEDULE,
  nodeCronEngine,
  SCHEDULE_TIME_ZONE,
  startMonthlyEmailScheduler,
  type CronEngine,
} from './monthly-email.scheduler.js';

// The scheduler of M6-D22: day 6 at 07:00 in Rio Verde, on startup and every hour. The cron engine
// is injected, so nothing here waits on real time.

function fakeCron() {
  const jobs: { expression: string; timeZone: string; task: () => Promise<void> }[] = [];
  let stopped = 0;
  const engine: CronEngine = {
    schedule(expression, timeZone, task) {
      jobs.push({ expression, timeZone, task });
      return {
        stop: () => {
          stopped += 1;
        },
      };
    },
  };
  return { engine, jobs, stopped: () => stopped };
}

function recordingLog() {
  const lines: { level: string; data: object; message: string }[] = [];
  const at = (level: string) => (data: object, message: string) => {
    lines.push({ level, data, message });
  };
  return { lines, info: at('info'), warn: at('warn'), error: at('error'), debug: at('debug') };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
}

describe('startMonthlyEmailScheduler', () => {
  it('schedules day 6 at 07:00 and every hour, in Rio Verde', async () => {
    const cron = fakeCron();
    const scheduler = startMonthlyEmailScheduler({
      cron: cron.engine,
      run: () => Promise.resolve(),
      log: recordingLog(),
    });

    expect([MONTHLY_SCHEDULE, HOURLY_SCHEDULE]).toEqual(['0 7 6 * *', '0 * * * *']);
    expect(SCHEDULE_TIME_ZONE).toBe('America/Sao_Paulo');
    expect(cron.jobs.map(({ expression, timeZone }) => [expression, timeZone])).toEqual([
      [MONTHLY_SCHEDULE, SCHEDULE_TIME_ZONE],
      [HOURLY_SCHEDULE, SCHEDULE_TIME_ZONE],
    ]);
    await scheduler.stop();
  });

  it('runs on startup and on every tick of both schedules', async () => {
    const cron = fakeCron();
    let runs = 0;
    const scheduler = startMonthlyEmailScheduler({
      cron: cron.engine,
      run: () => {
        runs += 1;
        return Promise.resolve();
      },
      log: recordingLog(),
    });
    await scheduler.idle();
    expect(runs).toBe(1);

    await cron.jobs[0]!.task();
    await cron.jobs[1]!.task();
    expect(runs).toBe(3);
    await scheduler.stop();
  });

  it('never runs two ticks at once', async () => {
    const cron = fakeCron();
    const gate = deferred();
    let active = 0;
    let most = 0;
    const scheduler = startMonthlyEmailScheduler({
      cron: cron.engine,
      run: async () => {
        active += 1;
        most = Math.max(most, active);
        await gate.promise;
        active -= 1;
      },
      log: recordingLog(),
    });
    const ticks = Promise.all([cron.jobs[0]!.task(), cron.jobs[1]!.task()]);
    gate.resolve();
    await ticks;
    expect(most).toBe(1);
    await scheduler.stop();
  });

  it('survives a failed run, logs only the error code and runs again', async () => {
    const cron = fakeCron();
    const log = recordingLog();
    let runs = 0;
    const scheduler = startMonthlyEmailScheduler({
      cron: cron.engine,
      run: () => {
        runs += 1;
        // What a Drizzle query error looks like: the message carries the parameters.
        return Promise.reject(
          new Error('Failed query: insert into email_outbox params: Maria Atleta', {
            cause: { code: '57014' },
          }),
        );
      },
      log,
    });

    await expect(scheduler.idle()).resolves.toBeUndefined();
    await expect(cron.jobs[1]!.task()).resolves.toBeUndefined();

    expect(runs).toBe(2);
    expect(log.lines.filter((line) => line.level === 'error')).toHaveLength(2);
    expect(log.lines[0]).toMatchObject({ data: { code: '57014' } });
    expect(JSON.stringify(log.lines)).not.toContain('Maria');
  });

  it('stops both schedules, waits for the run in flight and starts none afterwards', async () => {
    const cron = fakeCron();
    const gate = deferred();
    let runs = 0;
    const scheduler = startMonthlyEmailScheduler({
      cron: cron.engine,
      run: async () => {
        runs += 1;
        await gate.promise;
      },
      log: recordingLog(),
    });

    let stopped = false;
    const stopping = scheduler.stop().then(() => (stopped = true));
    // A whole turn of the event loop: one microtask passes even when stop waits for nothing.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(stopped).toBe(false);
    gate.resolve();
    await stopping;

    expect(cron.stopped()).toBe(2);
    await cron.jobs[1]!.task();
    expect(runs).toBe(1);
  });
});

describe('nodeCronEngine', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fires the monthly schedule at 07:00 of day 6 in Rio Verde, and not before', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-06T09:58:00Z'));
    let runs = 0;
    const job = nodeCronEngine(recordingLog()).schedule(
      MONTHLY_SCHEDULE,
      SCHEDULE_TIME_ZONE,
      () => {
        runs += 1;
        return Promise.resolve();
      },
    );

    await vi.advanceTimersByTimeAsync(60_000);
    expect(runs).toBe(0);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(runs).toBe(1);

    await job.stop();
    await vi.advanceTimersByTimeAsync(40 * 24 * 60 * 60_000);
    expect(runs).toBe(1);
  });
});
