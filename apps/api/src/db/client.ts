import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema/index.js';

export type Db = PostgresJsDatabase<typeof schema>;

export interface DbConnection {
  db: Db;
  close(): Promise<void>;
}

export function createDb(databaseUrl: string): DbConnection {
  const client = postgres(databaseUrl, { max: 10, connect_timeout: 2, onnotice: () => undefined });
  return { db: drizzle(client, { schema }), close: () => client.end({ timeout: 2 }) };
}
