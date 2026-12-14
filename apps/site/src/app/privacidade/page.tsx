import type { Metadata } from 'next';
import { LegalPageView } from '@/components/legal-page-view';
import { SiteShell } from '@/components/site-shell';
import { fetchPublicSite } from '@/lib/api';
import { loadLegalDocument } from '@/lib/legal';
import { absoluteUrl, getSiteUrl } from '@/lib/seo';

export const dynamic = 'force-dynamic';

const TITLE = 'Política de Privacidade';
const DESCRIPTION =
  'Política de Privacidade da Escolinha de Atletismo e Fundação Social JP em Rio Verde, GO.';

export function generateMetadata(): Metadata {
  const canonical = absoluteUrl('/privacidade', getSiteUrl());
  return {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical },
    openGraph: {
      type: 'website',
      locale: 'pt_BR',
      url: canonical,
      siteName: 'Escolinha JP',
      title: `${TITLE} | Escolinha JP`,
      description: DESCRIPTION,
    },
    twitter: {
      card: 'summary',
      title: `${TITLE} | Escolinha JP`,
      description: DESCRIPTION,
    },
  };
}

export default async function PrivacidadePage() {
  const site = await fetchPublicSite();
  const document = await loadLegalDocument('privacidade', {
    name: site?.foundation.name,
    email: site?.foundation.email,
  });

  return (
    <SiteShell site={site}>
      <LegalPageView title={TITLE} document={document} />
    </SiteShell>
  );
}
