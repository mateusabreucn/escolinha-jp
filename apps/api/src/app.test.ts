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
