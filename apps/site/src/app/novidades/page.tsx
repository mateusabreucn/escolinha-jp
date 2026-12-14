import type { Metadata } from 'next';
import { NewsListView } from '@/components/news-list-view';
import { SiteFallback } from '@/components/site-fallback';
import { SiteShell } from '@/components/site-shell';
import { fetchPublicPosts, fetchPublicSite } from '@/lib/api';
import { absoluteUrl, getSiteUrl } from '@/lib/seo';

export const dynamic = 'force-dynamic';

const DESCRIPTION =
  'Notícias, avisos e conquistas da Escolinha de Atletismo e Fundação Social JP em Rio Verde, GO.';

export async function generateMetadata(): Promise<Metadata> {
  const site = await fetchPublicSite();
  const siteUrl = getSiteUrl();
  const canonical = absoluteUrl('/novidades', siteUrl);
  const heroImage = site?.settings.heroImageUrl
    ? absoluteUrl(site.settings.heroImageUrl, siteUrl)
    : undefined;

  return {
    title: 'Novidades',
    description: DESCRIPTION,
    alternates: { canonical },
    openGraph: {
      type: 'website',
      locale: 'pt_BR',
      url: canonical,
      siteName: 'Escolinha JP',
      title: 'Novidades | Escolinha JP',
      description: DESCRIPTION,
      ...(heroImage ? { images: [{ url: heroImage, alt: 'Escolinha JP' }] } : {}),
    },
    twitter: {
      card: heroImage ? 'summary_large_image' : 'summary',
      title: 'Novidades | Escolinha JP',
      description: DESCRIPTION,
      ...(heroImage ? { images: [heroImage] } : {}),
    },
  };
}

export interface NovidadesPageProps {
  searchParams: Promise<{ cursor?: string | string[] }>;
}

export default async function NovidadesPage({ searchParams }: NovidadesPageProps) {
  const resolvedParams = await searchParams;
  const cursor = typeof resolvedParams.cursor === 'string' ? resolvedParams.cursor : undefined;

  const [site, postsResult] = await Promise.all([fetchPublicSite(), fetchPublicPosts(cursor)]);

  if (postsResult.status === 'error') {
    return <SiteFallback />;
  }

  return (
    <SiteShell site={site}>
      {postsResult.status === 'invalid_cursor' ? (
        <NewsListView items={[]} nextCursor={null} hasPreviousPage={false} invalidCursor />
      ) : (
        <NewsListView
          items={postsResult.page.items}
          nextCursor={postsResult.page.nextCursor}
          hasPreviousPage={Boolean(cursor)}
        />
      )}
    </SiteShell>
  );
}
