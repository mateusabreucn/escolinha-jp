import { defineConfig, devices } from '@playwright/test';

const databaseUrl =
  process.env.DATABASE_URL ?? 'postgres://escolinha:escolinha@localhost:54329/escolinha';
const siteRevalidateSecret = process.env.SITE_REVALIDATE_SECRET ?? 'e2e-test-revalidate-secret';

// Runs against the built apps (run `pnpm build` first). Needs Postgres with the schema migrated.
export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { trace: 'retain-on-failure' },
  projects: [
    {
      name: 'mobile',
      use: { ...devices['Desktop Chrome'], viewport: { width: 360, height: 780 }, hasTouch: true },
    },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: [
    {
      command: 'node apps/api/dist/server.js',
      cwd: '..',
      url: 'http://localhost:3000/api/health',
      env: {
        APP_ENV: 'test',
        LOG_LEVEL: 'warn',
        PORT: '3000',
        DATABASE_URL: databaseUrl,
        // The panel is served by `vite preview`; its Origin must match for non-GET API calls.
        APP_URL: 'http://localhost:4173',
        // `vite preview` stands where Caddy does: a spec may send its own client address in
        // X-Forwarded-For, so the per-address limits don't add up across specs (support/setup.ts).
        TRUSTED_PROXY_CIDR: '127.0.0.1/32',
        // Keeps the invite token in email_outbox.payload so the tests can build the link (M3-D12).
        EMAIL_DRIVER: 'log',
        // Uploaded files stay on disk; the local driver is refused in staging and production.
        STORAGE_DRIVER: 'local',
        // Revalidate the public site on every public content change so edits appear immediately.
        SITE_REVALIDATE_URL: 'http://127.0.0.1:3100/api/revalidate',
        SITE_REVALIDATE_SECRET: siteRevalidateSecret,
      },
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'pnpm --filter @escolinha/web preview',
      cwd: '..',
      url: 'http://localhost:4173',
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'pnpm --filter @escolinha/site start',
      cwd: '..',
      url: 'http://localhost:3100',
      env: {
        API_INTERNAL_URL: 'http://127.0.0.1:3000',
        SITE_REVALIDATE_SECRET: siteRevalidateSecret,
      },
      reuseExistingServer: !process.env.CI,
    },
  ],
});
