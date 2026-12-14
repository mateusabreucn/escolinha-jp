import type { PublicSite } from '@escolinha/api-client';
import type { ReactNode } from 'react';
import { SiteFooter } from './site-footer';
import { SiteHeader, type SiteNavItem } from './site-header';

const DEFAULT_FOUNDATION: PublicSite['foundation'] = {
  name: 'Escolinha de Atletismo e Fundação Social JP',
  address: 'Rua 24 esq. c/ Av. 77, nº 636, Bairro Martins, CEP 75904-105, Rio Verde, GO',
  phone: '(64) 99273-7883',
  email: 'escolinhadeatletismojp@gmail.com',
  cbatClubCode: null,
  cbatClubAcronym: null,
};

const DEFAULT_INSTAGRAM_URL = 'https://www.instagram.com/escolinhajp/';

export function buildSubpageNavItems(site: PublicSite | null): SiteNavItem[] {
  if (!site) {
    return [
      { href: '/#circuito', label: 'Corridas' },
      { href: '/#quem-somos', label: 'Quem somos' },
      { href: '/novidades', label: 'Novidades' },
      { href: '/#onde-estamos', label: 'Onde estamos' },
    ];
  }

  const { settings, foundation, sections, races, partners, news, events } = site;
  const hasRaces = sections.races && races.length > 0;
  const hasAbout =
    sections.about &&
    Boolean(
      (settings.aboutText && settings.aboutText.children.length > 0) ||
      settings.aboutImageUrl ||
      settings.aboutNumbers.length > 0 ||
      foundation.cbatClubCode,
    );
  const hasPartners = sections.partners && partners.length > 0;
  const hasNews = sections.news && news.length > 0;
  const hasEvents = sections.events && events.length > 0;

  return [
    ...(hasRaces ? [{ href: '/#circuito', label: 'Corridas' }] : []),
    ...(hasAbout ? [{ href: '/#quem-somos', label: 'Quem somos' }] : []),
    ...(hasPartners ? [{ href: '/#parceiros', label: 'Parceiros' }] : []),
    ...(hasNews ? [{ href: '/novidades', label: 'Novidades' }] : []),
    ...(hasEvents ? [{ href: '/#eventos', label: 'Eventos' }] : []),
    { href: '/#onde-estamos', label: 'Onde estamos' },
  ];
}

export interface SiteShellProps {
  site: PublicSite | null;
  children: ReactNode;
  logoSrc?: string;
}

export function SiteShell({ site, children, logoSrc = '/brand/shield.svg' }: SiteShellProps) {
  const foundation = site?.foundation ?? DEFAULT_FOUNDATION;
  const instagramUrl = site ? site.settings.instagramUrl : DEFAULT_INSTAGRAM_URL;
  const navItems = buildSubpageNavItems(site);

  return (
    <div className="flex min-h-[100dvh] flex-col overflow-x-clip bg-background text-foreground">
      <SiteHeader
        brandName="Escolinha JP"
        navItems={navItems}
        instagramUrl={instagramUrl}
        logoSrc={logoSrc}
        homeHref="/"
      />
      <main id="conteudo" className="flex-1">
        {children}
      </main>
      <SiteFooter foundation={foundation} instagramUrl={instagramUrl} logoSrc={logoSrc} />
    </div>
  );
}
