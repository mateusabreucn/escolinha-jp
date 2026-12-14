import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import robots from './robots';

describe('robots.txt', () => {
  const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://escolinhajp.com.br';
  });

  afterEach(() => {
    if (originalSiteUrl === undefined) {
      delete process.env.NEXT_PUBLIC_SITE_URL;
    } else {
      process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
    }
  });

  it('allows public media while disallowing /api and advertises sitemap.xml', () => {
    const result = robots();
    expect(result.rules).toEqual({
      userAgent: '*',
      allow: ['/', '/api/public/media/'],
      disallow: '/api',
    });
    expect(result.sitemap).toBe('https://escolinhajp.com.br/sitemap.xml');
  });
});
