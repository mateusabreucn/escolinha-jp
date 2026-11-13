import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './env.js';

const databaseUrl = 'postgres://u:p@localhost:5432/db';

describe('loadConfig', () => {
  it('applies defaults', () => {
    const config = loadConfig({ DATABASE_URL: databaseUrl, APP_ENV: 'test' });
    expect(config).toMatchObject({
      appEnv: 'test',
      host: '0.0.0.0',
      port: 3000,
      databaseUrl,
      logLevel: 'info',
      appVersion: 'dev',
    });
  });

  it('names the missing DATABASE_URL', () => {
    expect(() => loadConfig({ APP_ENV: 'test' })).toThrow(ConfigError);
    expect(() => loadConfig({ APP_ENV: 'test' })).toThrow(/DATABASE_URL/);
  });

  it('names every invalid variable at once', () => {
    const attempt = () => loadConfig({ DATABASE_URL: 'mysql://x', APP_ENV: 'test', PORT: 'abc' });
    expect(attempt).toThrow(/DATABASE_URL/);
    expect(attempt).toThrow(/PORT/);
  });
});
