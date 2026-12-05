/** How long a request may wait for an answer before it counts as no network (weak signal). */
export const REQUEST_TIMEOUT_MS = 15_000;

/**
 * Why a request was given up: it got no answer in time. Named like the browser's own timeout
 * error, so `isNetworkFailure` treats it as no network, never as a refusal.
 */
export class RequestTimeoutError extends Error {
  override name = 'TimeoutError';

  constructor() {
    super(`No answer within ${REQUEST_TIMEOUT_MS} ms`);
  }
}

/**
 * Runs `request` with a signal that aborts after `REQUEST_TIMEOUT_MS`, or as soon as `parent`
 * aborts (TanStack Query cancelling). `fetch` then rejects with the abort reason. Used only by the
 * requests the offline roll call depends on (M6-D6): `/auth/me`, the opening and the sync. Uploads
 * and downloads keep no limit.
 */
export async function withTimeout<T>(
  request: (signal: AbortSignal) => Promise<T>,
  parent?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new RequestTimeoutError()), REQUEST_TIMEOUT_MS);
  const forward = () => controller.abort(parent?.reason);
  if (parent?.aborted) forward();
  else parent?.addEventListener('abort', forward, { once: true });
  try {
    return await request(controller.signal);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', forward);
  }
}
