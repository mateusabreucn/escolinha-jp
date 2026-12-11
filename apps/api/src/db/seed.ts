import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config/env.js';
import { localYear } from '../lib/rio-verde-date.js';
import { seedCatalogDefaults } from '../modules/catalogs/catalogs.seed.js';
import { bootstrapFirstAdmin, type BootstrapAdminResult } from '../modules/users/users.service.js';
import { createDb } from './client.js';
import { foundationSettings, siteSettings } from './schema/index.js';

export interface SeedOptions {
  /** M3-D11: from BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_NAME. A null email skips the step. */
  bootstrapAdmin?: { email: string | null; name: string };
  /** Clock override for deterministic tests; defaults to the current wall clock. */
  now?: () => Date;
}

export interface SeedResult {
  bootstrapAdmin: BootstrapAdminResult | 'not_configured';
}

/** Idempotent: safe to run on every deploy. */
export async function runSeed(databaseUrl: string, options: SeedOptions = {}): Promise<SeedResult> {
  const connection = createDb(databaseUrl);
  const now = options.now ?? (() => new Date());
  try {
    await connection.db
      .insert(foundationSettings)
      .values({ id: 1, name: 'Escolinha JP' })
      .onConflictDoNothing();
    await connection.db
      .insert(siteSettings)
      .values({ id: 1, activeCircuitYear: localYear(now()) })
      .onConflictDoNothing();
    await seedCatalogDefaults(connection.db);

    const bootstrap = options.bootstrapAdmin;
    if (!bootstrap?.email) return { bootstrapAdmin: 'not_configured' };
    return {
      bootstrapAdmin: await bootstrapFirstAdmin(connection.db, {
        email: bootstrap.email,
        fullName: bootstrap.name,
      }),
    };
  } finally {
    await connection.close();
  }
}

/** One line for the deploy log. Never the email: logs hold no personal data. */
const BOOTSTRAP_MESSAGES: Record<SeedResult['bootstrapAdmin'], string> = {
  invited: 'bootstrap admin: invited (the invite email is queued)',
  admin_exists: 'bootstrap admin: skipped, an admin already exists',
  email_taken: 'bootstrap admin: skipped, a user with BOOTSTRAP_ADMIN_EMAIL already exists',
  not_configured: 'bootstrap admin: skipped, BOOTSTRAP_ADMIN_EMAIL is not set',
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = loadConfig(process.env);
  const result = await runSeed(config.databaseUrl, {
    bootstrapAdmin: { email: config.bootstrapAdminEmail, name: config.bootstrapAdminName },
  });
  process.stdout.write(`seed: done; ${BOOTSTRAP_MESSAGES[result.bootstrapAdmin]}\n`);
}
