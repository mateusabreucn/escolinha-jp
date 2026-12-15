const FALLBACK_SITE_URL = 'http://localhost:3100';
const CONFIG_PATH = '/config.json';

let configuredSiteUrl: string | undefined;

/**
 * Accepts only a plain https address and returns its origin. A missing, malformed or non-https
 * value (`javascript:`, `data:`, credentials in the URL) is rejected, so the panel never links to it.
 */
export function parsePublicSiteUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.hostname === '' || url.username || url.password) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Reads the runtime config the panel container serves at `/config.json` (one image for every
 * environment). Any failure keeps the local fallback: dev and test have no such file.
 * Call once before the first render.
 */
export async function loadRuntimeConfig(fetchImpl: typeof fetch = fetch): Promise<void> {
  configuredSiteUrl = undefined;
  try {
    const response = await fetchImpl(CONFIG_PATH, { cache: 'no-store' });
    if (!response.ok) return;
    const body: unknown = await response.json();
    const siteUrl =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>).siteUrl
        : undefined;
    configuredSiteUrl = parsePublicSiteUrl(siteUrl) ?? undefined;
  } catch {
    // No config (dev server, offline, malformed body): keep the fallback.
  }
}

/** Test helper: forget the loaded config. */
export function resetRuntimeConfig(): void {
  configuredSiteUrl = undefined;
}

/** Public address of the site: the runtime config, or the local dev site when there is none. */
export function getPublicSiteUrl(): string {
  return configuredSiteUrl ?? FALLBACK_SITE_URL;
}
