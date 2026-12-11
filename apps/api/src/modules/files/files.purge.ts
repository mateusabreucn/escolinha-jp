import { and, eq, lt, sql } from 'drizzle-orm';
import fp from 'fastify-plugin';
import type { AppConfig } from '../../config/env.js';
import type { Db } from '../../db/client.js';
import { files } from '../../db/schema/index.js';
import {
  nodeCronEngine,
  SCHEDULE_TIME_ZONE,
  type CronEngine,
} from '../attendance/monthly-email.scheduler.js';
import { createPublicStorageDriver, type StorageDriver } from './files.storage.js';

// An image uploaded for the public site and never saved into a row (the panel form was closed, the
// save failed) must not stay in the public bucket (M9 spec §11). M4 has no such purge, so this is
// the daily one: `site_image` files that no row points to, older than 24 hours.

/** An unattached image younger than this may still be about to be saved. */
export const ORPHAN_SITE_IMAGE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Every day at 03:30 in Rio Verde, when nobody is editing the site. */
export const PURGE_SCHEDULE = '30 3 * * *';

/** Qualified, because inside the sub-selects a bare `id` would be the other table's own column. */
const FILE_ID = sql`"files"."id"`;

export interface PurgeLogger {
  warn(data: object, message: string): void;
}

/**
 * Deletes the `files` rows (and then their objects) of public site images that nothing points to.
 * The foreign keys are the guard: a row that something references is never deleted, and a save
 * racing with the purge fails on the missing image instead of keeping a broken link. Answers how
 * many images it removed. A failed object delete is logged as a fixed text and leaves one object
 * with no row.
 */
export async function purgeOrphanSiteImages({
  db,
  storage,
  now,
  log,
}: {
  db: Db;
  storage: StorageDriver;
  now: () => Date;
  log: PurgeLogger;
}): Promise<number> {
  const cutoff = new Date(now().getTime() - ORPHAN_SITE_IMAGE_MAX_AGE_MS);
  const removed = await db
    .delete(files)
    .where(
      and(
        eq(files.kind, 'site_image'),
        eq(files.bucket, storage.bucket),
        lt(files.createdAt, cutoff),
        sql`not exists (select 1 from site_settings s where s.hero_image_file_id = ${FILE_ID} or s.about_image_file_id = ${FILE_ID})`,
        sql`not exists (select 1 from site_races r where r.image_file_id = ${FILE_ID})`,
        sql`not exists (select 1 from site_partners p where p.logo_file_id = ${FILE_ID})`,
        sql`not exists (select 1 from post_images i where i.public_file_id = ${FILE_ID})`,
      ),
    )
    .returning({ storageKey: files.storageKey });

  for (const { storageKey } of removed) {
    try {
      await storage.delete(storageKey);
    } catch {
      log.warn({ job: 'site-image-purge' }, 'could not remove a purged site image object');
    }
  }
  return removed.length;
}

export interface SiteImagePurgePluginOptions {
  db: Db;
  config: Pick<AppConfig, 'storageDriver' | 'localStorageDir' | 'r2'>;
  /** `SCHEDULER_ENABLED`. */
  enabled: boolean;
  now: () => Date;
  /** Tests inject a fake; otherwise node-cron. */
  cron?: CronEngine | undefined;
}

/**
 * Runs the purge when the app is ready (the catch-up after a restart) and every day, and stops
 * with the app. Runs never overlap, and a failed one is logged and retried the next day.
 */
export const siteImagePurgePlugin = fp<SiteImagePurgePluginOptions>(
  (app, { db, config, enabled, now, cron }, done) => {
    let running: Promise<void> = Promise.resolve();
    let stopJob: (() => void | Promise<void>) | undefined;
    let stopped = false;

    app.addHook('onReady', () => {
      if (!enabled) return;
      const storage = createPublicStorageDriver(config);
      const run = (): Promise<void> => {
        if (!stopped) {
          running = running.then(async () => {
            try {
              await purgeOrphanSiteImages({ db, storage, now, log: app.log });
            } catch (error) {
              // A query error carries its parameters: log only its kind.
              app.log.error(
                {
                  job: 'site-image-purge',
                  kind: error instanceof Error ? error.name : typeof error,
                },
                'scheduled job failed',
              );
            }
          });
        }
        return running;
      };
      const job = (cron ?? nodeCronEngine(app.log)).schedule(
        PURGE_SCHEDULE,
        SCHEDULE_TIME_ZONE,
        run,
      );
      stopJob = () => job.stop();
      void run();
    });
    app.addHook('onClose', async () => {
      stopped = true;
      await stopJob?.();
      await running;
    });
    done();
  },
  { name: 'site-image-purge' },
);
