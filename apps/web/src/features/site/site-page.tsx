import { ExternalLink } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { cn } from '@/lib/utils';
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

function SiteContent() {
  const [params, setParams] = useSearchParams();
  const current: SiteTabId = TABS.find((tab) => tab.id === params.get('aba'))?.id ?? 'corridas';
  const publicSiteUrl = getPublicSiteUrl();

  return (
    <>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">{SITE_UPDATE_NOTE}</p>
        <a
          href={publicSiteUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-2 self-start rounded-md border border-border bg-background px-4 text-sm font-medium text-primary hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:self-auto"
        >
          {VIEW_SITE_LABEL}
          <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
        </a>
      </div>
      <div
        role="tablist"
        aria-label="Seções do painel do site"
        className="flex overflow-x-auto border-b border-border"
      >
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`site-tab-${tab.id}`}
            aria-selected={current === tab.id}
            aria-controls={`site-panel-${tab.id}`}
            className={cn(
              'min-h-11 flex-1 whitespace-nowrap border-b-2 px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary sm:flex-none sm:px-4',
              current === tab.id
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
            onClick={() => setParams({ aba: tab.id }, { replace: true })}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`site-panel-${current}`} aria-labelledby={`site-tab-${current}`}>
        {current === 'corridas' && <RacesTab />}
        {current === 'parceiros' && <PartnersTab />}
        {current === 'textos' && <ContentTab />}
        {current === 'secoes' && <SectionsTab />}
      </div>
    </>
  );
}

/** `/site`: what management shows on the public site, in tabs controlled by `?aba=` (M9 §4.3). */
export function SitePage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">{SITE_TITLE}</h1>
      <SiteGate>
        <SiteContent />
      </SiteGate>
    </div>
  );
}
