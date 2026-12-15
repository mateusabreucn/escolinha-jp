import { isValidMonth } from '@escolinha/shared';
import type { AppConfig } from '../../config/env.js';

/** A row is tried this many times; the last failure marks it `failed`. */
export const maxAttempts = 5;

const baseDelayMs = 30_000;

/** Wait before the next try, after `attempt` tries have failed: 30 s, 1 min, 2 min, 4 min. */
export function retryDelayMs(attempt: number): number {
  return baseDelayMs * 2 ** (attempt - 1);
}

const dayMs = 24 * 60 * 60 * 1000;
const quotaResetMarginMs = 60_000;

/**
 * When to try again after the provider's daily quota answer: the next midnight UTC, when the quota
 * resets (Resend, free plan: 100 a day), plus a minute so a small clock difference never lands
 * before it. A try that is early only asks again; it never costs an attempt.
 */
export function nextQuotaResetAt(now: Date): Date {
  const nextMidnight = (Math.floor(now.getTime() / dayMs) + 1) * dayMs;
  return new Date(nextMidnight + quotaResetMarginMs);
}

export interface SuppressionInput {
  appEnv: AppConfig['appEnv'];
  driver: AppConfig['emailDriver'];
  allowlist: readonly string[];
  to: string;
}

/**
 * Outside production, a real send (`resend`) goes only to allowlisted addresses, so staging never
 * emails real people by accident (M3-D12). The `log` driver sends nothing, so nothing is suppressed.
 */
export function isSuppressed({ appEnv, driver, allowlist, to }: SuppressionInput): boolean {
  if (appEnv === 'production' || driver === 'log') return false;
  return !allowlist.includes(to.trim().toLowerCase());
}

/** The payload without the raw token. Everything else stays for support and audit. */
export function stripToken(payload: unknown): Record<string, unknown> | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const rest = { ...(payload as Record<string, unknown>) };
  delete rest.token;
  return rest;
}

/**
 * What an `attendance_monthly` row keeps once it is done: the month, never a copy of the report
 * (M6-D21).
 */
export function stripReport(payload: unknown): { month: string } | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const { month } = payload as { month?: unknown };
  return typeof month === 'string' && isValidMonth(month) ? { month } : null;
}
