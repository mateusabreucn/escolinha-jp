import type { AppConfig } from '../../src/config/env.js';

/** The panel origin integration tests send in `Origin` (the development/test default of APP_URL). */
export const TEST_APP_URL = 'http://localhost:5173';

/** A complete config for `buildApp` in tests: silent logs, no trusted proxy. */
export function testConfig(databaseUrl: string, overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    appEnv: 'test',
    host: '127.0.0.1',
    port: 0,
    databaseUrl,
    logLevel: 'fatal',
    appVersion: '1.2.3',
    commit: 'abc1234',
    trustedProxyCidr: null,
    appUrl: TEST_APP_URL,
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
    ...overrides,
  };
}
