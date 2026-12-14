import type { SiteRevalidateConfig } from '../../config/env.js';

/** Default timeout for the site revalidation POST (M9-D12): 3 seconds. */
export const SITE_REVALIDATE_TIMEOUT_MS = 3_000;

export interface RevalidateLog {
  warn(data: object, message: string): void;
}

export interface SiteRevalidator {
  /**
   * Fires a non-blocking POST to the public site's revalidation endpoint. Call ONLY after the
   * database transaction has committed. Never throws, never delays the caller, and never retries.
   */
  notify(): void;
  /** Aborts any in-flight revalidation requests (used on graceful server shutdown). */
  close?: () => void;
}

export const NOOP_SITE_REVALIDATOR: SiteRevalidator = {
  notify() {
    // Unconfigured (tests / local development): do nothing.
  },
};

export interface CreateSiteRevalidatorOptions {
  config: SiteRevalidateConfig | null;
  log: RevalidateLog;
  /** Override for tests so timeout behaviour does not wait 3 seconds. */
  timeoutMs?: number;
}

/**
 * Strips username, password, query string and fragment from a URL before logging so credentials
 * or query tokens can never reach the log.
 */
function safeTarget(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  } catch {
    return '<invalid-url>';
  }
}

/** Extracts a safe, credential-free reason/code from a fetch error. */
function errorDetails(error: unknown): { reason: 'timeout' | 'network_error'; code?: string } {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      return { reason: 'timeout' };
    }
    const cause = error.cause as { code?: unknown } | undefined;
    const code = typeof cause?.code === 'string' ? cause.code : undefined;
    return code ? { reason: 'network_error', code } : { reason: 'network_error' };
  }
  return { reason: 'network_error' };
}

/**
 * Builds the on-demand revalidation sender (M9-D12).
 *
 * When `config` is null, returns `NOOP_SITE_REVALIDATOR`. Otherwise each `notify()` fires one
 * `POST` with `x-revalidate-secret`, bounded by `timeoutMs` (default 3 s). Failures and timeouts
 * are logged at `warn` without the secret or URL credentials and never fail or delay the write.
 */
export function createSiteRevalidator({
  config,
  log,
  timeoutMs = SITE_REVALIDATE_TIMEOUT_MS,
}: CreateSiteRevalidatorOptions): SiteRevalidator {
  if (config === null) return NOOP_SITE_REVALIDATOR;

  const target = safeTarget(config.url);
  const inFlight = new Set<AbortController>();
  let closed = false;

  async function send(): Promise<void> {
    if (closed) return;
    const shutdown = new AbortController();
    inFlight.add(shutdown);
    try {
      const signal = AbortSignal.any([shutdown.signal, AbortSignal.timeout(timeoutMs)]);
      const response = await fetch(config!.url, {
        method: 'POST',
        headers: { 'x-revalidate-secret': config!.secret },
        signal,
      });
      await response.body?.cancel().catch(() => undefined);
      if (!response.ok) {
        log.warn(
          { job: 'site-revalidate', target, status: response.status },
          'site revalidation returned non-2xx status',
        );
      }
    } catch (error) {
      if (shutdown.signal.aborted) return;
      log.warn(
        { job: 'site-revalidate', target, ...errorDetails(error) },
        'site revalidation request failed',
      );
    } finally {
      inFlight.delete(shutdown);
    }
  }

  return {
    notify() {
      void send();
    },
    close() {
      closed = true;
      for (const controller of inFlight) controller.abort();
      inFlight.clear();
    },
  };
}
