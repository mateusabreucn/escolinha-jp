import { Writable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import type { AppConfig } from './config/env.js';
import type { Db } from './db/client.js';

const config = (trustedProxyCidr: string | null): AppConfig => ({
  appEnv: 'test',
  host: '127.0.0.1',
  port: 0,
  databaseUrl: 'postgres://u:p@localhost:5432/db',
  logLevel: 'fatal',
  appVersion: '1.2.3',
  commit: 'abc1234',
  trustedProxyCidr,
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

describe('client IP behind the proxy', () => {
  let app: FastifyInstance | undefined;

  /** Sends a request from `remoteAddress` carrying X-Forwarded-For and returns the `request.ip` the API sees. */
  async function ipSeenBy(
    trustedProxyCidr: string | null,
    remoteAddress: string,
    forwardedFor: string,
  ): Promise<string> {
    const built = await buildApp({ config: config(trustedProxyCidr), db: {} as Db });
    app = built;
    built.get('/test/ip', (request) => ({ ip: request.ip }));
    const response = await built.inject({
      method: 'GET',
      url: '/test/ip',
      remoteAddress,
      headers: { 'x-forwarded-for': forwardedFor },
    });
    return response.json<{ ip: string }>().ip;
  }

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('keeps the socket IP when X-Forwarded-For comes from outside the trusted range', async () => {
    expect(await ipSeenBy('172.18.0.0/16', '10.9.9.9', '1.2.3.4')).toBe('10.9.9.9');
  });

  it('uses the forwarded IP when the request comes from the trusted range', async () => {
    expect(await ipSeenBy('172.18.0.0/16', '172.18.0.5', '1.2.3.4')).toBe('1.2.3.4');
  });

  it('trusts nothing when no range is configured', async () => {
    expect(await ipSeenBy(null, '172.18.0.5', '1.2.3.4')).toBe('172.18.0.5');
  });

  it('cannot be spoofed by a forged chain: the rightmost untrusted hop wins', async () => {
    expect(await ipSeenBy('172.18.0.0/16', '172.18.0.5', '6.6.6.6, 1.2.3.4')).toBe('1.2.3.4');
  });
});

describe('shared HTTP behaviour', () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('answers an unknown route with the shared 404 body', async () => {
    app = await buildApp({ config: config(null), db: {} as Db });
    const response = await app.inject({ method: 'GET', url: '/api/nothing-here' });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: { code: 'not_found', message: expect.any(String) as string },
    });
  });

  it('rejects a non-GET request without the panel Origin before routing', async () => {
    app = await buildApp({ config: config(null), db: {} as Db });
    const response = await app.inject({ method: 'POST', url: '/api/nothing-here' });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({
      error: { code: 'forbidden', message: expect.any(String) as string },
    });
  });

  it('lets a non-GET request with the panel Origin through to routing', async () => {
    app = await buildApp({ config: config(null), db: {} as Db });
    const response = await app.inject({
      method: 'POST',
      url: '/api/nothing-here',
      headers: { origin: 'http://localhost:5173' },
    });
    expect(response.statusCode).toBe(404);
  });

  it('does not ask GET requests for an Origin', async () => {
    app = await buildApp({ config: config(null), db: {} as Db });
    const response = await app.inject({ method: 'GET', url: '/api/openapi.json' });
    expect(response.statusCode).toBe(200);
  });

  it('logs the request path without its query string, where searches carry CPFs and emails', async () => {
    const lines: string[] = [];
    app = await buildApp({
      config: { ...config(null), logLevel: 'info' },
      db: {} as Db,
      logStream: new Writable({
        write(chunk: Buffer, _encoding, done) {
          lines.push(chunk.toString('utf8'));
          done();
        },
      }),
    });
    await app.inject({ method: 'GET', url: '/api/nothing-here?search=111.444.777-35&page=2' });

    const log = lines.join('');
    expect(log).toContain('"url":"/api/nothing-here"');
    expect(log).not.toContain('111.444.777-35');
    expect(log).not.toContain('search=');
  });

  it('answers malformed JSON with the shared 400 body', async () => {
    app = await buildApp({ config: config(null), db: {} as Db });
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' },
      payload: '{"email":',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('bad_request');
  });
});
