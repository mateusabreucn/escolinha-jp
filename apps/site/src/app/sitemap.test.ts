import type { PublicSitemap } from '@escolinha/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchPublicSitemapMock = vi.fn<() => Promise<PublicSitemap | null>>();

vi.mock('@/lib/api', () => ({
  fetchPublicSitemap: () => fetchPublicSitemapMock(),
}));

import sitemap from './sitemap';

describe('sitemap.xml', () => {
  const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;

  beforeEach(() => {
    fetchPublicSitemapMock.mockReset();
    process.env.NEXT_PUBLIC_SITE_URL = 'https://escolinhajp.com.br';
  });

  afterEach(() => {
    if (originalSiteUrl === undefined) {
      delete process.env.NEXT_PUBLIC_SITE_URL;
    } else {
      process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
    }
  });

  it('includes home, /novidades, legal pages, and every public post', async () => {
    fetchPublicSitemapMock.mockResolvedValue({
      posts: [
        { id: '00000000-0000-4000-8000-000000000031', updatedAt: '2027-04-20T12:00:00Z' },
        { id: '00000000-0000-4000-8000-000000000032', updatedAt: '2027-04-21T15:30:00Z' },
      ],
    });

    const entries = await sitemap();
    const urls = entries.map((entry) => entry.url);

    expect(urls).toEqual([
      'https://escolinhajp.com.br/',
      'https://escolinhajp.com.br/novidades',
      'https://escolinhajp.com.br/privacidade',
      'https://escolinhajp.com.br/termos',
      'https://escolinhajp.com.br/novidades/00000000-0000-4000-8000-000000000031',
      'https://escolinhajp.com.br/novidades/00000000-0000-4000-8000-000000000032',
    ]);
    expect(entries[4]?.lastModified).toEqual(new Date('2027-04-20T12:00:00Z'));
  });

  it('still returns the static routes when the API is unreachable', async () => {
    fetchPublicSitemapMock.mockResolvedValue(null);

    const entries = await sitemap();
    expect(entries.map((entry) => entry.url)).toEqual([
      'https://escolinhajp.com.br/',
      'https://escolinhajp.com.br/novidades',
      'https://escolinhajp.com.br/privacidade',
      'https://escolinhajp.com.br/termos',
    ]);
  });
});
