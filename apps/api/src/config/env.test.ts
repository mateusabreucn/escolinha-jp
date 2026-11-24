import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './env.js';

const databaseUrl = 'postgres://u:p@localhost:5432/db';
const appUrl = 'https://app-hml.example.org';
const emailResend = {
  EMAIL_DRIVER: 'resend',
  RESEND_API_KEY: 're_test_key',
  EMAIL_FROM: 'Escolinha JP <nao-responda@example.org>',
};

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
      const missing = {
        ...emailResend,
        DATABASE_URL: databaseUrl,
        APP_ENV: appEnv,
        APP_URL: appUrl,
      };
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
      const missing = {
        ...emailResend,
        DATABASE_URL: databaseUrl,
        APP_ENV: appEnv,
        TRUSTED_PROXY_CIDR: cidr,
      };
      expect(() => loadConfig(missing)).toThrow(/APP_URL/);
      expect(loadConfig({ ...missing, APP_URL: appUrl }).appUrl).toBe(appUrl);
    });
  });

  describe('email settings', () => {
    const base = { DATABASE_URL: databaseUrl };
    const deployed = (appEnv: string) => ({
      ...base,
      APP_ENV: appEnv,
      APP_URL: appUrl,
      TRUSTED_PROXY_CIDR: '172.18.0.0/16',
    });

    it('defaults to the log driver with no key, sender or allowlist', () => {
      expect(loadConfig(base)).toMatchObject({
        emailDriver: 'log',
        resendApiKey: null,
        emailFrom: null,
        emailAllowlist: [],
      });
    });

    it('rejects an unknown driver', () => {
      expect(() => loadConfig({ ...base, EMAIL_DRIVER: 'smtp' })).toThrow(/EMAIL_DRIVER/);
    });

    it.each(['staging', 'production'])('rejects the log driver in %s', (appEnv) => {
      expect(() => loadConfig(deployed(appEnv))).toThrow(/EMAIL_DRIVER/);
      expect(() => loadConfig({ ...deployed(appEnv), EMAIL_DRIVER: 'log' })).toThrow(
        /EMAIL_DRIVER/,
      );
      expect(loadConfig({ ...deployed(appEnv), ...emailResend }).emailDriver).toBe('resend');
    });

    it('requires the key and the sender with the resend driver, naming both', () => {
      const attempt = () => loadConfig({ ...base, EMAIL_DRIVER: 'resend' });
      expect(attempt).toThrow(/RESEND_API_KEY/);
      expect(attempt).toThrow(/EMAIL_FROM/);
    });

    it('never puts the API key in an error message', () => {
      const attempt = () =>
        loadConfig({ ...base, EMAIL_DRIVER: 'resend', RESEND_API_KEY: 're_super_secret' });
      expect(attempt).toThrow(ConfigError);
      expect(attempt).not.toThrow(/re_super_secret/);
    });

    it('reads the key and the sender', () => {
      const config = loadConfig({ ...base, ...emailResend });
      expect(config.resendApiKey).toBe('re_test_key');
      expect(config.emailFrom).toBe('Escolinha JP <nao-responda@example.org>');
    });

    it('parses the allowlist: trimmed, lower-cased, no empty entries', () => {
      const config = loadConfig({ ...base, EMAIL_ALLOWLIST: ' A@X.com, b@y.com ,, ' });
      expect(config.emailAllowlist).toEqual(['a@x.com', 'b@y.com']);
    });
  });

  describe('bootstrap admin (M3-D11)', () => {
    const base = { DATABASE_URL: databaseUrl, APP_ENV: 'test' };

    it('is off by default, with the default name', () => {
      const config = loadConfig(base);
      expect(config.bootstrapAdminEmail).toBeNull();
      expect(config.bootstrapAdminName).toBe('Administrador');
    });

    it('treats empty values as unset', () => {
      const config = loadConfig({ ...base, BOOTSTRAP_ADMIN_EMAIL: '', BOOTSTRAP_ADMIN_NAME: ' ' });
      expect(config.bootstrapAdminEmail).toBeNull();
      expect(config.bootstrapAdminName).toBe('Administrador');
    });

    it('reads the email trimmed and lower-cased, and the name trimmed', () => {
      const config = loadConfig({
        ...base,
        BOOTSTRAP_ADMIN_EMAIL: ' Mateus@Example.org ',
        BOOTSTRAP_ADMIN_NAME: ' Mateus Abreu ',
      });
      expect(config.bootstrapAdminEmail).toBe('mateus@example.org');
      expect(config.bootstrapAdminName).toBe('Mateus Abreu');
    });

    it('rejects a malformed email, naming the variable but not the value', () => {
      const attempt = () => loadConfig({ ...base, BOOTSTRAP_ADMIN_EMAIL: 'nao-e-email' });
      expect(attempt).toThrow(/BOOTSTRAP_ADMIN_EMAIL/);
      expect(attempt).not.toThrow(/nao-e-email/);
    });

    it('rejects a name over 200 characters', () => {
      expect(() => loadConfig({ ...base, BOOTSTRAP_ADMIN_NAME: 'a'.repeat(201) })).toThrow(
        /BOOTSTRAP_ADMIN_NAME/,
      );
    });
  });
});
