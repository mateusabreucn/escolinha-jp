import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './env.js';

const databaseUrl = 'postgres://u:p@localhost:5432/db';
const appUrl = 'https://app-hml.example.org';

describe('loadConfig', () => {
  it('applies defaults', () => {
    const config = loadConfig({ DATABASE_URL: databaseUrl, APP_ENV: 'test' });
    expect(config).toMatchObject({
      appEnv: 'test',
      host: '0.0.0.0',
      port: 3000,
      databaseUrl,
      logLevel: 'info',
      commit: 'dev',
    });
    expect(config.appVersion).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('reads the commit from APP_COMMIT', () => {
    const sha = 'a'.repeat(40);
    expect(loadConfig({ DATABASE_URL: databaseUrl, APP_COMMIT: sha }).commit).toBe(sha);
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

  describe('TRUSTED_PROXY_CIDR', () => {
    const cidr = '172.18.0.0/16';

    it('trusts nothing by default in development and test', () => {
      expect(loadConfig({ DATABASE_URL: databaseUrl }).trustedProxyCidr).toBeNull();
      const testConfig = loadConfig({ DATABASE_URL: databaseUrl, APP_ENV: 'test' });
      expect(testConfig.trustedProxyCidr).toBeNull();
    });

    it('accepts an IPv4 CIDR', () => {
      const config = loadConfig({ DATABASE_URL: databaseUrl, TRUSTED_PROXY_CIDR: cidr });
      expect(config.trustedProxyCidr).toBe(cidr);
    });

    it('accepts an IPv6 CIDR', () => {
      const config = loadConfig({ DATABASE_URL: databaseUrl, TRUSTED_PROXY_CIDR: 'fd00::/64' });
      expect(config.trustedProxyCidr).toBe('fd00::/64');
    });

    it.each([
      '172.18.0.0',
      '172.18.0.0/33',
      '999.1.1.1/8',
      'proxy/16',
      'true',
      '0.0.0.0/0',
      '::/0',
    ])('rejects %s', (value) => {
      expect(() => loadConfig({ DATABASE_URL: databaseUrl, TRUSTED_PROXY_CIDR: value })).toThrow(
        /TRUSTED_PROXY_CIDR/,
      );
    });

    it.each(['staging', 'production'])('is required in %s', (appEnv) => {
      const missing = { DATABASE_URL: databaseUrl, APP_ENV: appEnv, APP_URL: appUrl };
      expect(() => loadConfig(missing)).toThrow(/TRUSTED_PROXY_CIDR/);
      expect(loadConfig({ ...missing, TRUSTED_PROXY_CIDR: cidr }).trustedProxyCidr).toBe(cidr);
    });
  });

  describe('APP_URL', () => {
    const cidr = '172.18.0.0/16';

    it('defaults to the local panel in development and test', () => {
      expect(loadConfig({ DATABASE_URL: databaseUrl }).appUrl).toBe('http://localhost:5173');
      const testConfig = loadConfig({ DATABASE_URL: databaseUrl, APP_ENV: 'test' });
      expect(testConfig.appUrl).toBe('http://localhost:5173');
    });

    it('keeps only the origin, without a trailing slash', () => {
      const config = loadConfig({ DATABASE_URL: databaseUrl, APP_URL: 'https://app.example.org/' });
      expect(config.appUrl).toBe('https://app.example.org');
    });

    it.each([
      'app.example.org',
      'ftp://app.example.org',
      'https://app.example.org/panel',
      'https://app.example.org/?x=1',
      'https://user:pass@app.example.org',
    ])('rejects %s', (value) => {
      expect(() => loadConfig({ DATABASE_URL: databaseUrl, APP_URL: value })).toThrow(/APP_URL/);
    });

    it.each(['staging', 'production'])('is required in %s', (appEnv) => {
      const missing = { DATABASE_URL: databaseUrl, APP_ENV: appEnv, TRUSTED_PROXY_CIDR: cidr };
      expect(() => loadConfig(missing)).toThrow(/APP_URL/);
      expect(loadConfig({ ...missing, APP_URL: appUrl }).appUrl).toBe(appUrl);
    });
  });
});
