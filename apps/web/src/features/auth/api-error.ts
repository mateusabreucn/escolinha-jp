export interface ApiError {
  code: string;
  message: string;
}

/**
 * The generated client throws the parsed response body. Every non-2xx body of this API is
 * `{ error: { code, message } }` (M3-D15); anything else (a network failure, an HTML error page)
 * gives `null`.
 */
export function readApiError(error: unknown): ApiError | null {
  if (typeof error !== 'object' || error === null || !('error' in error)) return null;
  const inner = error.error;
  if (typeof inner !== 'object' || inner === null) return null;
  const { code, message } = inner as Record<string, unknown>;
  if (typeof code !== 'string' || typeof message !== 'string') return null;
  return { code, message };
}

/**
 * The API's pt-BR message when the error has one of the `allowedCodes`, otherwise `fallback`.
 * Codes outside the list (server errors, anything unexpected) never reach the screen as raw text.
 */
export function messageForError(
  error: unknown,
  allowedCodes: readonly string[],
  fallback: string,
): string {
  const apiError = readApiError(error);
  return apiError && allowedCodes.includes(apiError.code) ? apiError.message : fallback;
}

/**
 * The request never got an answer: no network, DNS, the server unreachable, or no answer in time
 * (`withTimeout`). `fetch` rejects with a `TypeError`, or with a `TimeoutError` when the time ran
 * out (compared by name: tests and browsers may build it in another realm). A 5xx or a 401 is an
 * answer, never this.
 */
export function isNetworkFailure(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error.name === 'TypeError' || error.name === 'TimeoutError')
  );
}
