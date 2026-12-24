import { ExternalLink } from 'lucide-react';
import { can } from '@escolinha/shared';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Page } from '@/components/ui/page';
import { TabBar } from '@/components/ui/tab-bar';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { ContentTab } from './content-tab';
import { SITE_TITLE, SITE_UPDATE_NOTE, VIEW_SITE_LABEL } from './labels';
import { PartnersTab } from './partners-tab';
import { RacesTab } from './races-tab';
import { SectionsTab } from './sections-tab';
import { SiteGate } from './site-gate';
import { getPublicSiteUrl } from './site-url';

const TABS = [
  { id: 'corridas', label: 'Corridas' },
  { id: 'parceiros', label: 'Parceiros' },
  { id: 'textos', label: 'Textos e fotos' },
  { id: 'secoes', label: 'Seções' },
] as const;

type SiteTabId = (typeof TABS)[number]['id'];

/** `/site`: what management shows on the public site, in tabs controlled by `?aba=` (M9 §4.3). */
export function SitePage() {
  const { actor } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'site.manage');
  const [params, setParams] = useSearchParams();
  const current: SiteTabId = TABS.find((tab) => tab.id === params.get('aba'))?.id ?? 'corridas';

  return (
    <Page
      title={SITE_TITLE}
      {...(allowed && {
        description: SITE_UPDATE_NOTE,
        actions: (
          <Button asChild variant="secondary">
            <a href={getPublicSiteUrl()} target="_blank" rel="noopener noreferrer">
              {VIEW_SITE_LABEL}
              <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
            </a>
          </Button>
        ),
        toolbar: (
          <TabBar
            label="Seções do painel do site"
            prefix="site"
            tabs={TABS}
            current={current}
            onSelect={(id) => setParams({ aba: id }, { replace: true })}
          />
        ),
      })}
    >
      <SiteGate>
        <div
          role="tabpanel"
          id={`site-panel-${current}`}
          aria-labelledby={`site-tab-${current}`}
          className="flex flex-1 flex-col gap-4"
        >
          {current === 'corridas' && <RacesTab />}
          {current === 'parceiros' && <PartnersTab />}
          {current === 'textos' && <ContentTab />}
          {current === 'secoes' && <SectionsTab />}
        </div>
      </SiteGate>
    </Page>
  );
}
