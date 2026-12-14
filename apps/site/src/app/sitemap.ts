import type { MetadataRoute } from 'next';
import { fetchPublicSitemap } from '@/lib/api';
import { absoluteUrl, getSiteUrl } from '@/lib/seo';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();
  const staticEntries: MetadataRoute.Sitemap = [
    { url: absoluteUrl('/', siteUrl) },
    { url: absoluteUrl('/novidades', siteUrl) },
    { url: absoluteUrl('/privacidade', siteUrl) },
    { url: absoluteUrl('/termos', siteUrl) },
  ];

  const data = await fetchPublicSitemap();
  if (!data) return staticEntries;

  const postEntries: MetadataRoute.Sitemap = data.posts.map((post) => ({
    url: absoluteUrl(`/novidades/${post.id}`, siteUrl),
    lastModified: new Date(post.updatedAt),
  }));

  return [...staticEntries, ...postEntries];
}
