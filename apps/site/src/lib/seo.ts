import type { PublicPost, PublicSite } from '@escolinha/api-client';
import { excerpt, plainText } from '@escolinha/shared';
import { isSafeExternalUrl } from './format';

const DEFAULT_SITE_URL = 'https://escolinhajp.com.br';

// Read per request, never at build time: every page is `force-dynamic` and the site image is built
// without NEXT_PUBLIC_SITE_URL (Next.js would inline it), so one image serves staging and production.
export function getSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configured) return DEFAULT_SITE_URL;
  try {
    const parsed = new URL(configured);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return DEFAULT_SITE_URL;
    }
    return parsed.origin;
  } catch {
    return DEFAULT_SITE_URL;
  }
}

export function absoluteUrl(path: string, siteUrl = getSiteUrl()): string {
  const normalizedBase = siteUrl.replace(/\/$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

export function postExcerpt(post: PublicPost, maxChars = 160): string {
  const text = plainText(excerpt(post.body, maxChars)).replace(/\s+/g, ' ').trim();
  return text.length > 0 ? text : post.title;
}

export function buildSportsOrganizationJsonLd(
  site: PublicSite,
  siteUrl = getSiteUrl(),
): Record<string, unknown> {
  const { foundation, settings } = site;
  const name = foundation.name ?? 'Escolinha JP';
  const normalizedUrl = siteUrl.replace(/\/$/, '');
  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'SportsOrganization',
    name,
    url: normalizedUrl,
    sport: 'Atletismo',
    logo: absoluteUrl('/brand/shield.svg', normalizedUrl),
  };

  if (foundation.address) {
    jsonLd.address = {
      '@type': 'PostalAddress',
      streetAddress: foundation.address,
      addressLocality: 'Rio Verde',
      addressRegion: 'GO',
      addressCountry: 'BR',
    };
  }
  if (foundation.phone) {
    jsonLd.telephone = foundation.phone;
  }
  if (foundation.email) {
    jsonLd.email = foundation.email;
  }
  if (isSafeExternalUrl(settings.instagramUrl)) {
    jsonLd.sameAs = [settings.instagramUrl];
  }
  if (foundation.cbatClubCode) {
    jsonLd.identifier = {
      '@type': 'PropertyValue',
      propertyID: 'CBAt',
      value: foundation.cbatClubCode,
      ...(foundation.cbatClubAcronym ? { name: foundation.cbatClubAcronym } : {}),
    };
  }

  return jsonLd;
}

export function buildArticleJsonLd(
  post: PublicPost,
  foundationName: string,
  siteUrl = getSiteUrl(),
): Record<string, unknown> {
  const normalizedUrl = siteUrl.replace(/\/$/, '');
  const description = postExcerpt(post, 160);
  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: post.title,
    datePublished: post.day,
    url: absoluteUrl(`/novidades/${post.id}`, normalizedUrl),
    inLanguage: 'pt-BR',
    description,
    publisher: {
      '@type': 'SportsOrganization',
      name: foundationName,
      url: normalizedUrl,
    },
  };

  if (post.images.length > 0) {
    jsonLd.image = post.images.map((image) => absoluteUrl(image.url, normalizedUrl));
  }

  return jsonLd;
}

/** Escapes `<` so embedded JSON-LD can never close its enclosing `<script>` tag. */
export function serializeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
