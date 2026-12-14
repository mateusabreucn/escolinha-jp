import type { MetadataRoute } from 'next';
import { absoluteUrl, getSiteUrl } from '@/lib/seo';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/api/public/media/'],
      disallow: '/api',
    },
    sitemap: absoluteUrl('/sitemap.xml', getSiteUrl()),
  };
}
