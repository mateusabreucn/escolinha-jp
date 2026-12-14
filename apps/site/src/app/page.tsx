import type { Metadata } from 'next';
import { HomeView } from '@/components/home-view';
import { SiteFallback } from '@/components/site-fallback';
import { fetchPublicSite } from '@/lib/api';
import { absoluteUrl, buildSportsOrganizationJsonLd, getSiteUrl, serializeJsonLd } from '@/lib/seo';

// Render on request so build-time static prerendering never bakes the fallback page into the image;
// `fetchPublicSite` caches the API response in Next's Data Cache (`tags: ['site']`, 5m revalidate).
export const dynamic = 'force-dynamic';

const SHIELD_LOGO_PATH = '/brand/shield.svg';
const DEFAULT_DESCRIPTION =
  'Escolinha de Atletismo e Fundação Social JP: formação esportiva e Circuito de Corridas de Rua em Rio Verde, GO.';

export async function generateMetadata(): Promise<Metadata> {
  const site = await fetchPublicSite();
  const siteUrl = getSiteUrl();
  const canonical = absoluteUrl('/', siteUrl);
  const title = site?.settings.heroHeadline ?? site?.foundation.name ?? 'Escolinha JP';
  const description = site?.settings.heroSubline ?? DEFAULT_DESCRIPTION;
  const heroImage = site?.settings.heroImageUrl
    ? absoluteUrl(site.settings.heroImageUrl, siteUrl)
    : undefined;

  return {
    title: { absolute: title === 'Escolinha JP' ? title : `Escolinha JP: ${title}` },
    description,
    alternates: { canonical },
    openGraph: {
      type: 'website',
      locale: 'pt_BR',
      url: canonical,
      siteName: 'Escolinha JP',
      title,
      description,
      ...(heroImage ? { images: [{ url: heroImage, alt: title }] } : {}),
    },
    twitter: {
      card: heroImage ? 'summary_large_image' : 'summary',
      title,
      description,
      ...(heroImage ? { images: [heroImage] } : {}),
    },
  };
}

export default async function HomePage() {
  const site = await fetchPublicSite();
  if (!site) {
    return <SiteFallback logoSrc={SHIELD_LOGO_PATH} />;
  }
  const jsonLd = buildSportsOrganizationJsonLd(site);
  return (
    <>
      <script
        type="application/ld+json"
        // Safe: serializeJsonLd escapes `<` as `\u003c` on server-controlled schema.org JSON.
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <HomeView site={site} logoSrc={SHIELD_LOGO_PATH} />
    </>
  );
}
