import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import type { AppConfig } from '../../config/env.js';
import { createDb } from '../../db/client.js';
import { runSeed } from '../../db/seed.js';

const baseConfig = (databaseUrl: string): AppConfig => ({
  appEnv: 'test',
  host: '127.0.0.1',
  port: 0,
  databaseUrl,
  logLevel: 'fatal',
  appVersion: '1.2.3',
  commit: 'abc1234',
  trustedProxyCidr: null,
  appUrl: 'http://localhost:5173',
  emailDriver: 'log',
  resendApiKey: null,
  emailFrom: null,
  emailAllowlist: [],
  bootstrapAdminEmail: null,
  bootstrapAdminName: 'Administrador',
  storageDriver: 'local',
  localStorageDir: '.data/test-files',
  r2: null,
  schedulerEnabled: false,
  siteRevalidate: null,
});

describe('GET /api/health', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await startTestDatabase();
  });
  afterAll(async () => {
    await database.stop();
  });

  it('returns 200 when the database answers', async () => {
    const connection = createDb(database.url);
    const app: FastifyInstance = await buildApp({
      config: baseConfig(database.url),
      db: connection.db,
    });
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: 'ok',
      db: 'ok',
      version: '1.2.3',
      commit: 'abc1234',
    });
    await app.close();
    await connection.close();
  });

  it('returns 503 within 3 seconds when the database is unreachable', async () => {
    const unreachable = 'postgres://u:p@127.0.0.1:1/db';
    const connection = createDb(unreachable);
    const app = await buildApp({ config: baseConfig(unreachable), db: connection.db });
    const startedAt = Date.now();
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    expect(Date.now() - startedAt).toBeLessThan(3000);
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      status: 'error',
      db: 'error',
      version: '1.2.3',
      commit: 'abc1234',
    });
    await app.close();
    await connection.close();
  });

  it('exposes the OpenAPI document with the health route', async () => {
    const connection = createDb(database.url);
    const app = await buildApp({ config: baseConfig(database.url), db: connection.db });
    const response = await app.inject({ method: 'GET', url: '/api/openapi.json' });
    expect(response.statusCode).toBe(200);
    expect(Object.keys(response.json<{ paths: object }>().paths)).toContain('/api/health');
    await app.close();
    await connection.close();
  });
});

describe('database foundation', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await startTestDatabase();
  });
  afterAll(async () => {
    await database.stop();
  });

  it('creates foundation_settings and seeds exactly one row, even when run twice', async () => {
    await runSeed(database.url);
    await runSeed(database.url);
    const connection = createDb(database.url);
    const rows = await connection.db.execute(
      sql`select id, low_attendance_threshold, low_attendance_min_days from foundation_settings`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 1,
      low_attendance_threshold: 60,
      low_attendance_min_days: 3,
    });
    await connection.close();
  });
});
