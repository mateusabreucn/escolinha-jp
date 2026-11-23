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
  const needsProxy = values.APP_ENV === 'staging' || values.APP_ENV === 'production';
  if (needsProxy && values.TRUSTED_PROXY_CIDR === undefined) {
    throw new ConfigError(
      `Invalid environment configuration:\n- TRUSTED_PROXY_CIDR: required when APP_ENV is ${values.APP_ENV}`,
    );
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
  };
}
