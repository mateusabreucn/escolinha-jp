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

/** Parses environment variables. Throws a ConfigError naming every invalid variable (never its value). */
export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`,
    );
    throw new ConfigError(`Invalid environment configuration:\n- ${problems.join('\n- ')}`);
  }
  const values = parsed.data;
  const deployed = values.APP_ENV === 'staging' || values.APP_ENV === 'production';
  if (deployed) {
    const missing = (['TRUSTED_PROXY_CIDR', 'APP_URL'] as const).filter(
      (name) => values[name] === undefined,
    );
    if (missing.length > 0) {
      const problems = missing.map((name) => `${name}: required when APP_ENV is ${values.APP_ENV}`);
      throw new ConfigError(`Invalid environment configuration:\n- ${problems.join('\n- ')}`);
    }
  }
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
  };
}
