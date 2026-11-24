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
});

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

/**
 * Parses environment variables. Collects every problem (basic validation, staging and production
 * rules, email rules) and throws one ConfigError naming each invalid variable, never its value.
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
  const deployed = appEnv.success && (appEnv.data === 'staging' || appEnv.data === 'production');
  if (deployed) {
    for (const name of ['TRUSTED_PROXY_CIDR', 'APP_URL'] as const) {
      if (env[name] === undefined) {
        problems.push(`${name}: required when APP_ENV is ${appEnv.data}`);
      }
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
  };
}
