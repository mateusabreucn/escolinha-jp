import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config/env.js';
import { createDb } from './client.js';
import { foundationSettings } from './schema/index.js';

/** Idempotent: safe to run on every deploy. */
export async function runSeed(databaseUrl: string): Promise<void> {
  const connection = createDb(databaseUrl);
  try {
    await connection.db
      .insert(foundationSettings)
      .values({ id: 1, name: 'Escolinha JP' })
      .onConflictDoNothing();
  } finally {
    await connection.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await runSeed(loadConfig(process.env).databaseUrl);
}
