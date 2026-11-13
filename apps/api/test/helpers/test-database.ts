import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { runMigrations } from '../../src/db/migrate.js';

export interface TestDatabase {
  url: string;
  stop(): Promise<void>;
}

/** Starts a disposable Postgres 18, applies all migrations, and returns its connection URL. */
export async function startTestDatabase(): Promise<TestDatabase> {
  const container = await new PostgreSqlContainer('postgres:18-alpine').start();
  const url = container.getConnectionUri();
  await runMigrations(url);
  return { url, stop: async () => void (await container.stop()) };
}
