import fp from 'fastify-plugin';
import type { AppConfig } from '../../config/env.js';
import type { Db } from '../../db/client.js';
import { createEmailDriver, type EmailDriver } from './email.drivers.js';
import { startEmailWorker, type EmailWorker } from './email.worker.js';

export interface EmailPluginOptions {
  db: Db;
  config: Pick<
    AppConfig,
    'appEnv' | 'appUrl' | 'emailDriver' | 'resendApiKey' | 'emailFrom' | 'emailAllowlist'
  >;
  /** Tests inject a fake; otherwise the driver comes from the config. */
  driver?: EmailDriver | undefined;
  intervalMs?: number | undefined;
  /** Tests only: false leaves the worker off. Defaults to true. */
  startWorker?: boolean | undefined;
}

/**
 * Runs the outbox worker inside the API process: starts when the app is ready and stops (waiting
 * for the send in flight) when it closes.
 */
export const emailPlugin = fp<EmailPluginOptions>(
  (app, { db, config, driver, intervalMs, startWorker = true }, done) => {
    const resolved = driver ?? createEmailDriver(config, app.log);
    let worker: EmailWorker | undefined;

    app.addHook('onReady', () => {
      if (!startWorker) return;
      worker = startEmailWorker({
        db,
        config,
        driver: resolved,
        log: app.log,
        ...(intervalMs === undefined ? {} : { intervalMs }),
      });
    });
    app.addHook('onClose', async () => {
      await worker?.stop();
    });
    done();
  },
  { name: 'email' },
);
