import type { PublicSite } from '@escolinha/api-client';

const DEFAULT_API_INTERNAL_URL = 'http://127.0.0.1:3000';
const FETCH_TIMEOUT_MS = 5_000;

export const SITE_CACHE_TAG = 'site';
export const SITE_REVALIDATE_SECONDS = 300;

export function getApiInternalUrl(): string {
  const configured = process.env.API_INTERNAL_URL?.trim();
  const base = configured && configured.length > 0 ? configured : DEFAULT_API_INTERNAL_URL;
  return base.replace(/\/$/, '');
}

/**
 * Fetches the public site payload from `GET /api/public/site` on the server (M9-D11, M9-D12).
 * Uses Next's fetch cache with tag `site` and a 5-minute `revalidate` safety net.
 * Returns `null` when the API is unreachable or returns a non-OK status so the caller can render
 * the M9-D20 fallback page.
 */
export async function fetchPublicSite(): Promise<PublicSite | null> {
  const url = `${getApiInternalUrl()}/api/public/site`;
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      next: {
        revalidate: SITE_REVALIDATE_SECONDS,
        tags: [SITE_CACHE_TAG],
      },
    });
    if (!response.ok) return null;
    return (await response.json()) as PublicSite;
  } catch {
    return null;
  }
}
