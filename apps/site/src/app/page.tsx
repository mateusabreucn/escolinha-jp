import { HomeView } from '@/components/home-view';
import { SiteFallback } from '@/components/site-fallback';
import { fetchPublicSite } from '@/lib/api';

// Render on request so build-time static prerendering never bakes the fallback page into the image;
// `fetchPublicSite` caches the API response in Next's Data Cache (`tags: ['site']`, 5m revalidate).
export const dynamic = 'force-dynamic';

const SHIELD_LOGO_PATH = '/brand/shield.svg';

export default async function HomePage() {
  const site = await fetchPublicSite();
  if (!site) {
    return <SiteFallback logoSrc={SHIELD_LOGO_PATH} />;
  }
  return <HomeView site={site} logoSrc={SHIELD_LOGO_PATH} />;
}
