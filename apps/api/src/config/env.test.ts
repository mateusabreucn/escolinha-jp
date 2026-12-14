import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './env.js';

const databaseUrl = 'postgres://u:p@localhost:5432/db';
const appUrl = 'https://app-hml.example.org';
const emailResend = {
  EMAIL_DRIVER: 'resend',
  RESEND_API_KEY: 're_test_key',
  EMAIL_FROM: 'Escolinha JP <nao-responda@example.org>',
};
const storageR2 = {
  STORAGE_DRIVER: 'r2',
  R2_ENDPOINT: 'https://0123456789abcdef.r2.cloudflarestorage.com',
  R2_ACCESS_KEY_ID: 'r2_test_access_key_id',
  R2_SECRET_ACCESS_KEY: 'r2_test_secret_access_key',
  R2_FILES_BUCKET: 'escolinha-staging-files',
  R2_PUBLIC_BUCKET: 'escolinha-staging-public',
};
const siteRevalidate = {
  SITE_REVALIDATE_URL: 'http://escolinha-staging-site:3100/api/revalidate',
  SITE_REVALIDATE_SECRET: 'a'.repeat(32),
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

    it('accepts a loopback /32 CIDR in development and test (Playwright E2E)', () => {
      expect(
        loadConfig({ DATABASE_URL: databaseUrl, TRUSTED_PROXY_CIDR: '127.0.0.1/32' })
          .trustedProxyCidr,
      ).toBe('127.0.0.1/32');
      expect(
        loadConfig({
          DATABASE_URL: databaseUrl,
          APP_ENV: 'test',
          TRUSTED_PROXY_CIDR: '127.0.0.1/32',
        }).trustedProxyCidr,
      ).toBe('127.0.0.1/32');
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

    it.each(['staging', 'production'])(
      'rejects loopback or narrow CIDRs that cannot contain the proxy network in %s',
      (appEnv) => {
        const deployed = {
          ...emailResend,
          ...storageR2,
          ...siteRevalidate,
          DATABASE_URL: databaseUrl,
          APP_ENV: appEnv,
          APP_URL: appUrl,
        };
        for (const value of [
          '172.18.0.2/32',
          '172.18.0.0/31',
          '172.18.0.0/30',
          '127.0.0.0/8',
          '127.0.0.1/32',
          '::1/128',
          'fd00::1/128',
        ]) {
          expect(() => loadConfig({ ...deployed, TRUSTED_PROXY_CIDR: value })).toThrow(
            /TRUSTED_PROXY_CIDR/,
          );
        }
      },
    );

    it.each(['staging', 'production'])('is required in %s', (appEnv) => {
      const missing = {
        ...emailResend,
        ...storageR2,
        ...siteRevalidate,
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
        ...storageR2,
        ...siteRevalidate,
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
      ...storageR2,
      ...siteRevalidate,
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

  describe('file storage (M4-D5)', () => {
    const base = { DATABASE_URL: databaseUrl };
    const deployed = (appEnv: string) => ({
      ...base,
      ...emailResend,
      ...siteRevalidate,
      APP_ENV: appEnv,
      APP_URL: appUrl,
      TRUSTED_PROXY_CIDR: '172.18.0.0/16',
    });

    it('defaults to the local driver in .data/files with no R2 settings', () => {
      expect(loadConfig(base)).toMatchObject({
        storageDriver: 'local',
        localStorageDir: '.data/files',
        r2: null,
      });
    });

    it('reads LOCAL_STORAGE_DIR', () => {
      const config = loadConfig({ ...base, LOCAL_STORAGE_DIR: '/tmp/escolinha-files' });
      expect(config.localStorageDir).toBe('/tmp/escolinha-files');
    });

    it('rejects an unknown driver', () => {
      expect(() => loadConfig({ ...base, STORAGE_DRIVER: 's3' })).toThrow(/STORAGE_DRIVER/);
    });

    it.each(['staging', 'production'])('refuses STORAGE_DRIVER=local in %s', (appEnv) => {
      expect(() => loadConfig(deployed(appEnv))).toThrow(
        new RegExp(`STORAGE_DRIVER: must be r2 when APP_ENV is ${appEnv}`),
      );
      expect(() => loadConfig({ ...deployed(appEnv), STORAGE_DRIVER: 'local' })).toThrow(
        /STORAGE_DRIVER/,
      );
      expect(loadConfig({ ...deployed(appEnv), ...storageR2 }).storageDriver).toBe('r2');
    });

    it('requires every R2 variable with the r2 driver, naming all five at once', () => {
      const attempt = () => loadConfig({ ...base, STORAGE_DRIVER: 'r2' });
      for (const name of [
        'R2_ENDPOINT',
        'R2_ACCESS_KEY_ID',
        'R2_SECRET_ACCESS_KEY',
        'R2_FILES_BUCKET',
        'R2_PUBLIC_BUCKET',
      ]) {
        expect(attempt).toThrow(new RegExp(`${name}: required when STORAGE_DRIVER is r2`));
      }
    });

    it('reads the R2 settings including the public bucket', () => {
      expect(loadConfig({ ...base, ...storageR2 }).r2).toEqual({
        endpoint: 'https://0123456789abcdef.r2.cloudflarestorage.com',
        accessKeyId: 'r2_test_access_key_id',
        secretAccessKey: 'r2_test_secret_access_key',
        bucket: 'escolinha-staging-files',
        publicBucket: 'escolinha-staging-public',
      });
    });

    it.each(['Escolinha_Public', 'a', 'bucket/with/slash'])(
      'rejects the public bucket name %s',
      (value) => {
        expect(() => loadConfig({ ...base, ...storageR2, R2_PUBLIC_BUCKET: value })).toThrow(
          /R2_PUBLIC_BUCKET/,
        );
      },
    );

    it('rejects R2_PUBLIC_BUCKET when it equals R2_FILES_BUCKET', () => {
      expect(() =>
        loadConfig({ ...base, ...storageR2, R2_PUBLIC_BUCKET: storageR2.R2_FILES_BUCKET }),
      ).toThrow(/R2_PUBLIC_BUCKET/);
    });

    it.each([
      '0123456789abcdef.r2.cloudflarestorage.com',
      'http://0123456789abcdef.r2.cloudflarestorage.com',
      'https://user:pass@0123456789abcdef.r2.cloudflarestorage.com',
      'https://0123456789abcdef.r2.cloudflarestorage.com/escolinha-staging-files',
    ])('rejects the endpoint %s', (value) => {
      expect(() => loadConfig({ ...base, ...storageR2, R2_ENDPOINT: value })).toThrow(
        /R2_ENDPOINT/,
      );
    });

    it.each(['Escolinha_Files', 'a', 'bucket/with/slash'])(
      'rejects the bucket name %s',
      (value) => {
        expect(() => loadConfig({ ...base, ...storageR2, R2_FILES_BUCKET: value })).toThrow(
          /R2_FILES_BUCKET/,
        );
      },
    );

    it('never puts an R2 secret in an error message', () => {
      const attempt = () =>
        loadConfig({
          ...base,
          APP_ENV: 'staging',
          STORAGE_DRIVER: 'r2',
          R2_ACCESS_KEY_ID: 'r2_key_id_secret',
          R2_SECRET_ACCESS_KEY: 'r2_access_secret',
          R2_ENDPOINT: 'https://user:endpoint_secret@x.r2.cloudflarestorage.com/path',
        });
      expect(attempt).toThrow(ConfigError);
      expect(attempt).not.toThrow(/r2_key_id_secret|r2_access_secret|endpoint_secret/);
    });
  });

  describe('SCHEDULER_ENABLED (M6-D22)', () => {
    const base = { DATABASE_URL: databaseUrl };
    const deployed = (appEnv: string) => ({
      ...base,
      ...emailResend,
      ...storageR2,
      ...siteRevalidate,
      APP_ENV: appEnv,
      APP_URL: appUrl,
      TRUSTED_PROXY_CIDR: '172.18.0.0/16',
    });

    it.each(['staging', 'production'])('is on by default in %s', (appEnv) => {
      expect(loadConfig(deployed(appEnv)).schedulerEnabled).toBe(true);
    });

    it.each([{}, { APP_ENV: 'development' }, { APP_ENV: 'test' }, { SCHEDULER_ENABLED: ' ' }])(
      'is off by default in development and test (%o)',
      (env) => {
        expect(loadConfig({ ...base, ...env }).schedulerEnabled).toBe(false);
      },
    );

    it('is turned on or off by the variable', () => {
      expect(loadConfig({ ...base, SCHEDULER_ENABLED: 'true' }).schedulerEnabled).toBe(true);
      expect(
        loadConfig({ ...deployed('production'), SCHEDULER_ENABLED: 'false' }).schedulerEnabled,
      ).toBe(false);
    });

    it.each(['1', 'yes', 'TRUE'])('rejects %s', (value) => {
      expect(() => loadConfig({ ...base, SCHEDULER_ENABLED: value })).toThrow(/SCHEDULER_ENABLED/);
    });
  });

  describe('site revalidation (M9-D12)', () => {
    const base = { DATABASE_URL: databaseUrl, APP_ENV: 'test' };
    const revalidateUrl = 'http://site:3100/api/revalidate';
    const revalidateSecret = 'super-secret-revalidate-token';

    it('is off by default when unset or blank', () => {
      expect(loadConfig(base).siteRevalidate).toBeNull();
      expect(
        loadConfig({ ...base, SITE_REVALIDATE_URL: ' ', SITE_REVALIDATE_SECRET: '' })
          .siteRevalidate,
      ).toBeNull();
    });

    it('stays off when only one of URL or secret is set', () => {
      expect(loadConfig({ ...base, SITE_REVALIDATE_URL: revalidateUrl }).siteRevalidate).toBeNull();
      expect(
        loadConfig({ ...base, SITE_REVALIDATE_SECRET: revalidateSecret }).siteRevalidate,
      ).toBeNull();
    });

    it('reads both URL and secret when set', () => {
      expect(
        loadConfig({
          ...base,
          SITE_REVALIDATE_URL: revalidateUrl,
          SITE_REVALIDATE_SECRET: revalidateSecret,
        }).siteRevalidate,
      ).toEqual({
        url: revalidateUrl,
        secret: revalidateSecret,
      });
    });

    it.each(['not-a-url', 'ftp://site:3100/api/revalidate', 'site:3100/api/revalidate'])(
      'rejects invalid SITE_REVALIDATE_URL %s without leaking its value',
      (value) => {
        const attempt = () =>
          loadConfig({
            ...base,
            SITE_REVALIDATE_URL: value,
            SITE_REVALIDATE_SECRET: revalidateSecret,
          });
        expect(attempt).toThrow(/SITE_REVALIDATE_URL/);
        expect(attempt).not.toThrow(new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
        expect(attempt).not.toThrow(/super-secret-revalidate-token/);
      },
    );

    it('never leaks URL credentials or secret in a ConfigError', () => {
      const attempt = () =>
        loadConfig({
          ...base,
          SITE_REVALIDATE_URL: 'ftp://admin:cred_secret@site:3100/api/revalidate',
          SITE_REVALIDATE_SECRET: 'header_secret_value',
        });
      expect(attempt).toThrow(ConfigError);
      expect(attempt).not.toThrow(/cred_secret|header_secret_value/);
    });

    it.each(['staging', 'production'])(
      'requires SITE_REVALIDATE_URL and SITE_REVALIDATE_SECRET together in %s',
      (appEnv) => {
        const deployed = {
          DATABASE_URL: databaseUrl,
          APP_ENV: appEnv,
          APP_URL: appUrl,
          TRUSTED_PROXY_CIDR: '172.18.0.0/16',
          ...emailResend,
          ...storageR2,
        };
        const missingBoth = () => loadConfig(deployed);
        expect(missingBoth).toThrow(
          new RegExp(`SITE_REVALIDATE_URL: required when APP_ENV is ${appEnv}`),
        );
        expect(missingBoth).toThrow(
          new RegExp(`SITE_REVALIDATE_SECRET: required when APP_ENV is ${appEnv}`),
        );

        const blankBoth = () =>
          loadConfig({ ...deployed, SITE_REVALIDATE_URL: ' ', SITE_REVALIDATE_SECRET: '' });
        expect(blankBoth).toThrow(
          new RegExp(`SITE_REVALIDATE_URL: required when APP_ENV is ${appEnv}`),
        );
        expect(blankBoth).toThrow(
          new RegExp(`SITE_REVALIDATE_SECRET: required when APP_ENV is ${appEnv}`),
        );

        expect(() =>
          loadConfig({ ...deployed, SITE_REVALIDATE_URL: siteRevalidate.SITE_REVALIDATE_URL }),
        ).toThrow(new RegExp(`SITE_REVALIDATE_SECRET: required when APP_ENV is ${appEnv}`));
        expect(() =>
          loadConfig({
            ...deployed,
            SITE_REVALIDATE_SECRET: siteRevalidate.SITE_REVALIDATE_SECRET,
          }),
        ).toThrow(new RegExp(`SITE_REVALIDATE_URL: required when APP_ENV is ${appEnv}`));

        expect(loadConfig({ ...deployed, ...siteRevalidate }).siteRevalidate).toEqual({
          url: siteRevalidate.SITE_REVALIDATE_URL,
          secret: siteRevalidate.SITE_REVALIDATE_SECRET,
        });
      },
    );

    it.each(['staging', 'production'])(
      'requires SITE_REVALIDATE_SECRET to be at least 24 characters in %s without leaking its value',
      (appEnv) => {
        const deployed = {
          DATABASE_URL: databaseUrl,
          APP_ENV: appEnv,
          APP_URL: appUrl,
          TRUSTED_PROXY_CIDR: '172.18.0.0/16',
          ...emailResend,
          ...storageR2,
          SITE_REVALIDATE_URL: siteRevalidate.SITE_REVALIDATE_URL,
        };
        const shortSecret = 'short_aaaaaaaaaaaaaaaaa';
        expect(shortSecret).toHaveLength(23);
        const attempt = () => loadConfig({ ...deployed, SITE_REVALIDATE_SECRET: shortSecret });
        expect(attempt).toThrow(ConfigError);
        expect(attempt).toThrow(/SITE_REVALIDATE_SECRET:.*24/);
        expect(attempt).not.toThrow(/short_aaaaaaaaaaaaaaaaa/);

        const exactSecret = 'exact_aaaaaaaaaaaaaaaaaa';
        expect(exactSecret).toHaveLength(24);
        expect(
          loadConfig({ ...deployed, SITE_REVALIDATE_SECRET: exactSecret }).siteRevalidate?.secret,
        ).toBe(exactSecret);
      },
    );
  });

  describe('one error for every problem (DEV-113)', () => {
    const message = (env: NodeJS.ProcessEnv): string => {
      try {
        loadConfig(env);
      } catch (error) {
        expect(error).toBeInstanceOf(ConfigError);
        return (error as ConfigError).message;
      }
      throw new Error('loadConfig did not throw');
    };
    const bulletCount = (text: string) => text.split('\n').filter((l) => l.startsWith('- ')).length;

    it('reports a missing APP_URL, the log driver and a missing TRUSTED_PROXY_CIDR together', () => {
      const text = message({ DATABASE_URL: databaseUrl, APP_ENV: 'staging', EMAIL_DRIVER: 'log' });
      expect(text).toMatch(/^Invalid environment configuration:/);
      expect(text).toMatch(/TRUSTED_PROXY_CIDR: required when APP_ENV is staging/);
      expect(text).toMatch(/APP_URL: required when APP_ENV is staging/);
      expect(text).toMatch(/EMAIL_DRIVER: must be resend when APP_ENV is staging/);
      expect(text).toMatch(/STORAGE_DRIVER: must be r2 when APP_ENV is staging/);
      expect(text).toMatch(/SITE_REVALIDATE_URL: required when APP_ENV is staging/);
      expect(text).toMatch(/SITE_REVALIDATE_SECRET: required when APP_ENV is staging/);
      expect(bulletCount(text)).toBe(6);
    });

    it('reports every missing deployed and resend variable in production', () => {
      const text = message({
        DATABASE_URL: databaseUrl,
        APP_ENV: 'production',
        EMAIL_DRIVER: 'resend',
      });
      for (const name of [
        'TRUSTED_PROXY_CIDR',
        'APP_URL',
        'RESEND_API_KEY',
        'EMAIL_FROM',
        'SITE_REVALIDATE_URL',
        'SITE_REVALIDATE_SECRET',
      ]) {
        expect(text).toContain(`${name}: required`);
      }
      expect(text).toMatch(/STORAGE_DRIVER: must be r2 when APP_ENV is production/);
      expect(bulletCount(text)).toBe(7);
    });

    it('reports basic validation problems together with the deployed and email rules', () => {
      const text = message({ DATABASE_URL: 'mysql://x', APP_ENV: 'staging', PORT: 'abc' });
      for (const name of [
        'DATABASE_URL',
        'PORT',
        'TRUSTED_PROXY_CIDR',
        'APP_URL',
        'EMAIL_DRIVER',
        'STORAGE_DRIVER',
        'SITE_REVALIDATE_URL',
        'SITE_REVALIDATE_SECRET',
      ]) {
        expect(text).toContain(name);
      }
      expect(bulletCount(text)).toBe(8);
    });

    it('reports a set-but-invalid variable once, without calling it missing', () => {
      const text = message({
        DATABASE_URL: databaseUrl,
        APP_ENV: 'staging',
        ...emailResend,
        ...storageR2,
        ...siteRevalidate,
        TRUSTED_PROXY_CIDR: 'not-a-cidr',
      });
      expect(text.match(/TRUSTED_PROXY_CIDR/g)).toHaveLength(1);
      expect(text).toMatch(/APP_URL: required/);
      expect(bulletCount(text)).toBe(2);
    });

    it('still reports the other groups when APP_ENV or EMAIL_DRIVER is itself invalid', () => {
      const text = message({ DATABASE_URL: databaseUrl, APP_ENV: 'qa', EMAIL_DRIVER: 'resend' });
      expect(text).toMatch(/APP_ENV/);
      expect(text).toMatch(/RESEND_API_KEY: required/);
      expect(text).toMatch(/EMAIL_FROM: required/);
    });

    it('never prints a value, even from a variable that is set but invalid', () => {
      const secrets = {
        DATABASE_URL: 'mysql://user:db_secret_pw@host/db',
        APP_ENV: 'staging',
        EMAIL_DRIVER: 'smtp_secret_driver',
        RESEND_API_KEY: '',
        EMAIL_FROM: 'sender_secret@example.org',
        TRUSTED_PROXY_CIDR: 'cidr_secret',
        APP_URL: 'https://user:url_secret@app.example.org/path',
        BOOTSTRAP_ADMIN_EMAIL: 'email_secret',
        PORT: 'port_secret',
        STORAGE_DRIVER: 'storage_secret',
        R2_ENDPOINT: 'endpoint_secret',
        R2_ACCESS_KEY_ID: 'keyid_secret',
        R2_SECRET_ACCESS_KEY: '',
        R2_FILES_BUCKET: 'Bucket_Secret',
        R2_PUBLIC_BUCKET: 'Public_Bucket_Secret',
        SITE_REVALIDATE_URL: 'ftp://user:reval_url_secret@site:3100/api/revalidate',
        SITE_REVALIDATE_SECRET: 'too_short_reval_secret',
      };
      const text = message(secrets);
      for (const value of Object.values(secrets)) {
        if (value !== 'staging' && value !== '') expect(text).not.toContain(value);
      }
      expect(text).not.toMatch(
        /db_secret_pw|url_secret|smtp_secret|cidr_secret|email_secret|port_secret|storage_secret|endpoint_secret|keyid_secret|Bucket_Secret|Public_Bucket_Secret|reval_url_secret|too_short_reval_secret/,
      );
    });
  });
});
