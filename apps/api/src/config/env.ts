import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { z } from 'zod';

/** An IPv4 or IPv6 CIDR such as `172.18.0.0/16`. A /0 range would trust every address, so it is rejected. */
function isTrustedProxyCidr(value: string): boolean {
  const [address, prefix, ...rest] = value.split('/');
  if (address === undefined || prefix === undefined || rest.length > 0) return false;
  const version = isIP(address);
  if (version === 0 || !/^\d{1,3}$/.test(prefix)) return false;
  const bits = Number(prefix);
  return bits >= 1 && bits <= (version === 4 ? 32 : 128);
}

/**
 * In staging and production, TRUSTED_PROXY_CIDR must contain the Docker `proxy` bridge network
 * (Caddy, API and site containers): reject loopback ranges and narrow prefixes (/30-/32 in IPv4,
 * /126-/128 in IPv6). Development and test may still use loopback /32 CIDRs (e.g. Playwright E2E).
 */
function canContainProxyNetwork(value: string): boolean {
  const [address, prefix] = value.split('/');
  if (address === undefined || prefix === undefined) return false;
  const version = isIP(address);
  const bits = Number(prefix);
  if (version === 4) {
    if (bits > 29) return false;
    return Number(address.split('.')[0]) !== 127;
  }
  if (version === 6) {
    if (bits > 125) return false;
    const normalized = address.toLowerCase();
    return normalized !== '::1' && normalized !== '0:0:0:0:0:0:0:1';
  }
  return false;
}

/** An http(s) origin such as `https://app.example.org`: no path, query, fragment or credentials. */
function isAppOrigin(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    (url.protocol === 'https:' || url.protocol === 'http:') &&
    url.username === '' &&
    url.password === '' &&
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === ''
  );
}

/**
 * The R2 S3 endpoint, such as `https://<account-id>.r2.cloudflarestorage.com`: https only, no
 * credentials, path, query or fragment (the bucket goes in R2_FILES_BUCKET).
 */
function isR2Endpoint(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    url.protocol === 'https:' &&
    url.username === '' &&
    url.password === '' &&
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === ''
  );
}

/** An http(s) URL (with optional path) for the site revalidation webhook (M9-D12). */
function isHttpUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' || url.protocol === 'http:';
}

/** S3 bucket naming: 3 to 63 lower-case letters, digits, dots and hyphens. */
const BUCKET_NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

const DEFAULT_APP_URL = 'http://localhost:5173';
const DEFAULT_BOOTSTRAP_ADMIN_NAME = 'Administrador';

/** An empty or blank value in an env file counts as unset. */
const blankAsUnset = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const envSchema = z.object({
  APP_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'must be a postgres:// URL'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  APP_COMMIT: z.string().min(1).default('dev'),
  TRUSTED_PROXY_CIDR: z
    .string()
    .refine(isTrustedProxyCidr, 'must be a CIDR such as 172.18.0.0/16 (not /0)')
    .optional(),
  APP_URL: z
    .string()
    .refine(isAppOrigin, 'must be an http(s) origin such as https://app.example.org')
    .optional(),
  EMAIL_DRIVER: z.enum(['resend', 'log']).default('log'),
  RESEND_API_KEY: z.string().min(1).optional(),
  EMAIL_FROM: z.string().min(1).optional(),
  EMAIL_ALLOWLIST: z.string().default(''),
  BOOTSTRAP_ADMIN_EMAIL: z.preprocess(
    blankAsUnset,
    z.string().trim().toLowerCase().pipe(z.email('must be an email address').max(254)).optional(),
  ),
  BOOTSTRAP_ADMIN_NAME: z.preprocess(
    blankAsUnset,
    z.string().trim().max(200).default(DEFAULT_BOOTSTRAP_ADMIN_NAME),
  ),
  STORAGE_DRIVER: z.enum(['r2', 'local']).default('local'),
  LOCAL_STORAGE_DIR: z.preprocess(blankAsUnset, z.string().default('.data/files')),
  R2_ENDPOINT: z.preprocess(
    blankAsUnset,
    z
      .string()
      .refine(
        isR2Endpoint,
        'must be an https origin such as https://<account-id>.r2.cloudflarestorage.com',
      )
      .optional(),
  ),
  R2_ACCESS_KEY_ID: z.preprocess(blankAsUnset, z.string().optional()),
  R2_SECRET_ACCESS_KEY: z.preprocess(blankAsUnset, z.string().optional()),
  R2_FILES_BUCKET: z.preprocess(
    blankAsUnset,
    z
      .string()
      .regex(
        BUCKET_NAME,
        'must be a bucket name: 3 to 63 lower-case letters, digits, dots, hyphens',
      )
      .optional(),
  ),
  R2_PUBLIC_BUCKET: z.preprocess(
    blankAsUnset,
    z
      .string()
      .regex(
        BUCKET_NAME,
        'must be a bucket name: 3 to 63 lower-case letters, digits, dots, hyphens',
      )
      .optional(),
  ),
  SCHEDULER_ENABLED: z.preprocess(blankAsUnset, z.enum(['true', 'false']).optional()),
  SITE_REVALIDATE_URL: z.preprocess(
    blankAsUnset,
    z
      .string()
      .refine(isHttpUrl, 'must be an http(s) URL such as https://site.example.org/api/revalidate')
      .optional(),
  ),
  SITE_REVALIDATE_SECRET: z.preprocess(blankAsUnset, z.string().optional()),
});

const R2_VARIABLES = [
  'R2_ENDPOINT',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_FILES_BUCKET',
  'R2_PUBLIC_BUCKET',
] as const;

const SITE_REVALIDATE_VARIABLES = ['SITE_REVALIDATE_URL', 'SITE_REVALIDATE_SECRET'] as const;
const MIN_SITE_REVALIDATE_SECRET_LENGTH = 24;

/** Where the `r2` storage driver connects. The two keys are secrets: never log them. */
export interface R2Config {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  /** The public site's bucket (M9-D8): re-encoded images only. Never the same as `bucket`. */
  publicBucket: string;
}

/** Where the API notifies the public site to refresh its cache (M9-D12). Secret: never log it. */
export interface SiteRevalidateConfig {
  url: string;
  secret: string;
}

export interface AppConfig {
  appEnv: 'development' | 'test' | 'staging' | 'production';
  host: string;
  port: number;
  databaseUrl: string;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';
  /** Semantic version from apps/api/package.json. */
  appVersion: string;
  /** Git commit the image was built from (set by CI), or 'dev'. */
  commit: string;
  /** Address range of the reverse proxy (Caddy) allowed to set X-Forwarded-For; null trusts nothing. */
  trustedProxyCidr: string | null;
  /** Origin of the panel, without a trailing slash. Non-GET /api requests must come from it (M3-D4). */
  appUrl: string;
  /** `log` only writes the email to the API log (development and test); `resend` sends it. */
  emailDriver: 'resend' | 'log';
  /** Secret. Set when `emailDriver` is `resend`; never log it. */
  resendApiKey: string | null;
  /** Sender such as `Escolinha JP <nao-responda@example.org>`; set when `emailDriver` is `resend`. */
  emailFrom: string | null;
  /** Lower-cased recipients allowed outside production; everyone else is suppressed. */
  emailAllowlist: string[];
  /** M3-D11: the seed invites this email as the first admin while no user holds `admin`. */
  bootstrapAdminEmail: string | null;
  /** Full name for the bootstrap admin's person record. */
  bootstrapAdminName: string;
  /** M4-D5: `local` (a directory; development and test only) or `r2` (Cloudflare R2, S3 API). */
  storageDriver: 'r2' | 'local';
  /** Directory the `local` driver writes to. */
  localStorageDir: string;
  /** Set when `storageDriver` is `r2`. Holds secrets; never log it. */
  r2: R2Config | null;
  /**
   * M6-D22: the in-process scheduler (the monthly attendance email). Unset, it is on in staging and
   * production and off in development (`pnpm dev`) and test.
   */
  schedulerEnabled: boolean;
  /** M9-D12: on-demand revalidation of the public site. Required in staging and production; null in dev/test when unset. */
  siteRevalidate: SiteRevalidateConfig | null;
}

// Same relative path works from src/config (dev, tests) and dist/config (image): ../../package.json.
function readPackageVersion(): string {
  const raw = readFileSync(new URL('../../package.json', import.meta.url), 'utf8');
  return (JSON.parse(raw) as { version: string }).version;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/** The R2 settings when the r2 driver is chosen; loadConfig has already checked all five are set. */
function r2Config(values: z.infer<typeof envSchema>): R2Config | null {
  const { R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_FILES_BUCKET, R2_PUBLIC_BUCKET } =
    values;
  if (
    values.STORAGE_DRIVER !== 'r2' ||
    R2_ENDPOINT === undefined ||
    R2_ACCESS_KEY_ID === undefined ||
    R2_SECRET_ACCESS_KEY === undefined ||
    R2_FILES_BUCKET === undefined ||
    R2_PUBLIC_BUCKET === undefined
  ) {
    return null;
  }
  return {
    // Keep the origin only: the S3 client appends the bucket and key itself.
    endpoint: new URL(R2_ENDPOINT).origin,
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
    bucket: R2_FILES_BUCKET,
    publicBucket: R2_PUBLIC_BUCKET,
  };
}

/**
 * Parses environment variables. Collects every problem (basic validation, staging and production
 * rules, email and storage rules) and throws one ConfigError naming each invalid variable, never its value.
 */
export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const parsed = envSchema.safeParse(env);
  const problems: string[] = [];
  if (!parsed.success) {
    problems.push(
      ...parsed.error.issues.map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`),
    );
  }
  // The rules below run even when basic validation failed, so one pass reports every problem.
  // APP_ENV and EMAIL_DRIVER only drive a rule when they are valid on their own.
  const appEnv = envSchema.shape.APP_ENV.safeParse(env.APP_ENV);
  const emailDriver = envSchema.shape.EMAIL_DRIVER.safeParse(env.EMAIL_DRIVER);
  const storageDriver = envSchema.shape.STORAGE_DRIVER.safeParse(env.STORAGE_DRIVER);
  const deployed = appEnv.success && (appEnv.data === 'staging' || appEnv.data === 'production');
  if (deployed) {
    for (const name of ['TRUSTED_PROXY_CIDR', 'APP_URL'] as const) {
      if (env[name] === undefined) {
        problems.push(`${name}: required when APP_ENV is ${appEnv.data}`);
      }
    }
    if (
      typeof env.TRUSTED_PROXY_CIDR === 'string' &&
      isTrustedProxyCidr(env.TRUSTED_PROXY_CIDR) &&
      !canContainProxyNetwork(env.TRUSTED_PROXY_CIDR)
    ) {
      problems.push(
        `TRUSTED_PROXY_CIDR: must be a non-loopback CIDR wide enough for the proxy network when APP_ENV is ${appEnv.data} (not /30-/32 or loopback)`,
      );
    }
    for (const name of SITE_REVALIDATE_VARIABLES) {
      if (blankAsUnset(env[name]) === undefined) {
        problems.push(`${name}: required when APP_ENV is ${appEnv.data}`);
      }
    }
    const revalidateSecret = blankAsUnset(env.SITE_REVALIDATE_SECRET);
    if (
      typeof revalidateSecret === 'string' &&
      revalidateSecret.length < MIN_SITE_REVALIDATE_SECRET_LENGTH
    ) {
      problems.push(
        `SITE_REVALIDATE_SECRET: must be at least ${MIN_SITE_REVALIDATE_SECRET_LENGTH} characters when APP_ENV is ${appEnv.data}`,
      );
    }
  }
  if (deployed && emailDriver.success && emailDriver.data === 'log') {
    problems.push(
      `EMAIL_DRIVER: must be resend when APP_ENV is ${appEnv.data} (log would hide real emails)`,
    );
  }
  if (emailDriver.success && emailDriver.data === 'resend') {
    for (const name of ['RESEND_API_KEY', 'EMAIL_FROM'] as const) {
      if (env[name] === undefined) {
        problems.push(`${name}: required when EMAIL_DRIVER is resend`);
      }
    }
  }
  if (deployed && storageDriver.success && storageDriver.data === 'local') {
    problems.push(
      `STORAGE_DRIVER: must be r2 when APP_ENV is ${appEnv.data} (local keeps files on the container disk)`,
    );
  }
  if (storageDriver.success && storageDriver.data === 'r2') {
    for (const name of R2_VARIABLES) {
      if (blankAsUnset(env[name]) === undefined) {
        problems.push(`${name}: required when STORAGE_DRIVER is r2`);
      }
    }
  }
  if (
    parsed.success &&
    parsed.data.R2_PUBLIC_BUCKET !== undefined &&
    parsed.data.R2_PUBLIC_BUCKET === parsed.data.R2_FILES_BUCKET
  ) {
    problems.push('R2_PUBLIC_BUCKET: must not be the same bucket as R2_FILES_BUCKET');
  }
  if (!parsed.success || problems.length > 0) {
    throw new ConfigError(`Invalid environment configuration:\n- ${problems.join('\n- ')}`);
  }
  const values = parsed.data;
  return {
    appEnv: values.APP_ENV,
    host: values.HOST,
    port: values.PORT,
    databaseUrl: values.DATABASE_URL,
    logLevel: values.LOG_LEVEL,
    appVersion: readPackageVersion(),
    commit: values.APP_COMMIT,
    trustedProxyCidr: values.TRUSTED_PROXY_CIDR ?? null,
    appUrl: new URL(values.APP_URL ?? DEFAULT_APP_URL).origin,
    emailDriver: values.EMAIL_DRIVER,
    resendApiKey: values.RESEND_API_KEY ?? null,
    emailFrom: values.EMAIL_FROM ?? null,
    emailAllowlist: values.EMAIL_ALLOWLIST.split(',')
      .map((address) => address.trim().toLowerCase())
      .filter((address) => address !== ''),
    bootstrapAdminEmail: values.BOOTSTRAP_ADMIN_EMAIL ?? null,
    bootstrapAdminName: values.BOOTSTRAP_ADMIN_NAME,
    storageDriver: values.STORAGE_DRIVER,
    localStorageDir: values.LOCAL_STORAGE_DIR,
    r2: r2Config(values),
    schedulerEnabled:
      values.SCHEDULER_ENABLED === undefined ? deployed : values.SCHEDULER_ENABLED === 'true',
    siteRevalidate:
      values.SITE_REVALIDATE_URL !== undefined && values.SITE_REVALIDATE_SECRET !== undefined
        ? { url: values.SITE_REVALIDATE_URL, secret: values.SITE_REVALIDATE_SECRET }
        : null,
  };
}
