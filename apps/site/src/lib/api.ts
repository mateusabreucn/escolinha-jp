import type { PublicPost, PublicPostsPage, PublicSite, PublicSitemap } from '@escolinha/api-client';

const DEFAULT_API_INTERNAL_URL = 'http://127.0.0.1:3000';
const FETCH_TIMEOUT_MS = 5_000;

export const SITE_CACHE_TAG = 'site';
export const SITE_REVALIDATE_SECONDS = 300;

export function getApiInternalUrl(): string {
  const configured = process.env.API_INTERNAL_URL?.trim();
  const base = configured && configured.length > 0 ? configured : DEFAULT_API_INTERNAL_URL;
  return base.replace(/\/$/, '');
}

function siteFetchInit(): RequestInit & { next: { revalidate: number; tags: string[] } } {
  return {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    next: {
      revalidate: SITE_REVALIDATE_SECONDS,
      tags: [SITE_CACHE_TAG],
    },
  };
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
    const response = await fetch(url, siteFetchInit());
    if (!response.ok) return null;
    return (await response.json()) as PublicSite;
  } catch {
    return null;
  }
}

export type PublicPostsResult =
  { status: 'ok'; page: PublicPostsPage } | { status: 'invalid_cursor' } | { status: 'error' };

/** Fetches one page of public posts (12 per page, cursor-paginated) from `GET /api/public/posts`. */
export async function fetchPublicPosts(cursor?: string): Promise<PublicPostsResult> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  const url = `${getApiInternalUrl()}/api/public/posts${query}`;
  try {
    const response = await fetch(url, siteFetchInit());
    if (response.status === 400) return { status: 'invalid_cursor' };
    if (!response.ok) return { status: 'error' };
    return { status: 'ok', page: (await response.json()) as PublicPostsPage };
  } catch {
    return { status: 'error' };
  }
}

export type PublicPostResult =
  { status: 'ok'; post: PublicPost } | { status: 'not_found' } | { status: 'error' };

/** Fetches a single public post from `GET /api/public/posts/:id`. Distinguishes 404 from API outages. */
export async function fetchPublicPost(id: string): Promise<PublicPostResult> {
  const url = `${getApiInternalUrl()}/api/public/posts/${encodeURIComponent(id)}`;
  try {
    const response = await fetch(url, siteFetchInit());
    if (response.status === 404) return { status: 'not_found' };
    if (!response.ok) return { status: 'error' };
    return { status: 'ok', post: (await response.json()) as PublicPost };
  } catch {
    return { status: 'error' };
  }
}

/** Fetches the public posts list for `sitemap.xml` from `GET /api/public/sitemap`. */
export async function fetchPublicSitemap(): Promise<PublicSitemap | null> {
  const url = `${getApiInternalUrl()}/api/public/sitemap`;
  try {
    const response = await fetch(url, siteFetchInit());
    if (!response.ok) return null;
    return (await response.json()) as PublicSitemap;
  } catch {
    return null;
  }
}
