const DEFAULT_PUBLIC_SITE_URL = 'http://localhost:3100';

/** Public address of the site from the Vite build configuration, falling back to local dev. */
export function getPublicSiteUrl(configured = import.meta.env.VITE_PUBLIC_SITE_URL): string {
  const trimmed = configured?.trim();
  if (trimmed && /^https?:\/\//i.test(trimmed)) return trimmed;
  return DEFAULT_PUBLIC_SITE_URL;
}
