import type { PublicSite } from '@escolinha/api-client';
import { ArrowRight, ArrowUpRight, Clock, Mail, MapPin, MessageCircle, Phone } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  buildMapEmbedUrl,
  formatEventPeriod,
  formatPhoneHref,
  formatWhatsappHref,
  isSafeExternalUrl,
} from '@/lib/format';
import { findNextRace } from '@/lib/home';
import { AboutStory } from './about-story';
import { ButtonLink } from './button-link';
import { Hero } from './hero';
import { PartnerGroups } from './partner-groups';
import { PostCard } from './post-card';
import { RaceCard } from './race-card';
import { SiteFooter } from './site-footer';
import { SiteHeader, type SiteNavItem } from './site-header';

export interface HomeViewProps {
  site: PublicSite;
  now?: Date;
  logoSrc?: string;
}

function SectionTitle({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2
      id={id}
      className="font-display text-[2rem] leading-[1.05] font-extrabold tracking-tight text-balance text-primary sm:text-4xl lg:text-5xl"
    >
      {children}
    </h2>
  );
}

/** A section with its title on top, on white or on the blue-tinted surface. */
function Section({
  id,
  title,
  action,
  muted = false,
  children,
}: {
  id: string;
  title: string;
  action?: ReactNode;
  muted?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-titulo`}
      className={`scroll-mt-20 py-14 lg:py-20 ${muted ? 'bg-muted' : 'bg-background'}`}
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-2 lg:mb-9">
          <SectionTitle id={`${id}-titulo`}>{title}</SectionTitle>
          {action}
        </div>
        {children}
      </div>
    </section>
  );
}

export function HomeView({ site, now, logoSrc = '/brand/shield.svg' }: HomeViewProps) {
  const { settings, foundation, sections, races, partners, news, events } = site;

  const hasRaces = sections.races && races.length > 0;
  const hasAboutContent = Boolean(
    (settings.aboutText && settings.aboutText.children.length > 0) ||
    settings.aboutImageUrl ||
    settings.aboutNumbers.length > 0 ||
    foundation.cbatClubCode,
  );
  const hasAbout = sections.about && hasAboutContent;
  const hasPartners = sections.partners && partners.length > 0;
  const hasNews = sections.news && news.length > 0;
  const hasEvents = sections.events && events.length > 0;

  const navItems: SiteNavItem[] = [
    ...(hasRaces ? [{ href: '#circuito', label: 'Corridas' }] : []),
    ...(hasAbout ? [{ href: '#quem-somos', label: 'Quem somos' }] : []),
    ...(hasPartners ? [{ href: '#parceiros', label: 'Parceiros' }] : []),
    ...(hasNews ? [{ href: '#novidades', label: 'Novidades' }] : []),
    ...(hasEvents ? [{ href: '#eventos', label: 'Eventos' }] : []),
    { href: '#onde-estamos', label: 'Onde estamos' },
  ];

  const today = now ?? new Date();
  const phoneHref = foundation.phone ? formatPhoneHref(foundation.phone) : null;
  const whatsappHref = settings.whatsapp ? formatWhatsappHref(settings.whatsapp) : null;
  const safeInstagram = isSafeExternalUrl(settings.instagramUrl) ? settings.instagramUrl : null;
  const safeMapUrl = isSafeExternalUrl(settings.mapUrl) ? settings.mapUrl : null;

  return (
    <div className="flex min-h-[100dvh] flex-col overflow-x-clip bg-background text-foreground">
      <SiteHeader
        brandName="Escolinha JP"
        navItems={navItems}
        instagramUrl={settings.instagramUrl}
        logoSrc={logoSrc}
      />

      <main id="conteudo" className="flex-1">
        <Hero
          headline={settings.heroHeadline ?? foundation.name ?? 'Escolinha JP'}
          subline={settings.heroSubline}
          imageUrl={settings.heroImageUrl}
          imageAlt={foundation.name ?? 'Escolinha JP'}
          circuitYear={settings.activeCircuitYear}
          race={hasRaces ? findNextRace(races, today) : null}
          hasCircuit={hasRaces}
        />

        {hasRaces && (
          <Section
            id="circuito"
            title={`Circuito de Corridas de Rua ${settings.activeCircuitYear}`}
          >
            <ol
              className={`divide-y divide-border md:grid md:grid-cols-2 md:gap-x-6 md:gap-y-10 md:divide-y-0 ${
                races.length < 4 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'
              }`}
            >
              {races.map((race) => (
                <li key={race.id} className="py-5 first:pt-0 last:pb-0 md:py-0">
                  <RaceCard race={race} now={today} />
                </li>
              ))}
            </ol>
          </Section>
        )}

        {hasAbout && (
          <section
            id="quem-somos"
            aria-labelledby="quem-somos-titulo"
            className="scroll-mt-20 bg-muted py-14 lg:py-20"
          >
            {/* Aligned to the top: opening the full story must not move the title or the photo. */}
            <div className="mx-auto grid max-w-6xl items-start gap-7 px-4 sm:px-6 lg:grid-cols-12 lg:gap-14">
              <div className={settings.aboutImageUrl ? 'lg:col-span-6' : 'lg:col-span-12'}>
                <SectionTitle id="quem-somos-titulo">Quem somos</SectionTitle>
                <div className="mt-5">
                  <AboutStory story={settings.aboutText} />
                </div>
                {foundation.cbatClubCode && (
                  <p className="mt-5 text-lg font-semibold text-foreground">
                    Filiada à CBAt, código {foundation.cbatClubCode}
                  </p>
                )}
                {settings.aboutNumbers.length > 0 && (
                  <dl className="mt-8 flex flex-wrap gap-x-10 gap-y-6">
                    {settings.aboutNumbers.map((item) => (
                      <div key={`${item.value}-${item.label}`} className="flex max-w-full flex-col">
                        <dt className="order-2 mt-1 max-w-56 leading-snug text-balance text-muted-foreground">
                          {item.label}
                        </dt>
                        <dd className="font-display order-1 text-4xl leading-none font-extrabold tracking-tight [overflow-wrap:anywhere] text-primary lg:text-5xl">
                          {item.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>

              {settings.aboutImageUrl && (
                <Image
                  src={settings.aboutImageUrl}
                  alt={foundation.name ?? 'Escolinha JP'}
                  width={800}
                  height={470}
                  sizes="(min-width: 1024px) 560px, 100vw"
                  className="order-first aspect-[800/470] w-full rounded-lg bg-background object-cover object-[50%_30%] lg:order-none lg:col-span-6"
                />
              )}
            </div>
          </section>
        )}

        {hasPartners && (
          <Section id="parceiros" title="Parceiros">
            <PartnerGroups partners={partners} />
          </Section>
        )}

        {hasNews && (
          <Section
            id="novidades"
            title="Novidades"
            muted
            action={
              <Link
                href="/novidades"
                className="inline-flex min-h-11 items-center gap-2 rounded-md font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <span>Ver todas</span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>
            }
          >
            <div className="grid gap-x-6 gap-y-10 md:grid-cols-3">
              {news.slice(0, 3).map((post) => (
                <PostCard key={post.id} post={post} heading="h3" />
              ))}
            </div>
          </Section>
        )}

        {hasEvents && (
          <Section id="eventos" title="Próximos eventos">
            <ul className="divide-y divide-border border-y border-border">
              {events.slice(0, 4).map((event) => (
                <li
                  key={event.id}
                  className="grid gap-x-8 gap-y-1 py-5 md:grid-cols-[17rem_minmax(0,1fr)] md:items-baseline"
                >
                  <time
                    dateTime={event.firstDay}
                    className="font-display text-2xl leading-tight font-extrabold tracking-tight text-foreground"
                  >
                    {formatEventPeriod(event.firstDay, event.lastDay)}
                  </time>
                  <div className="min-w-0">
                    <h3 className="font-sans text-lg leading-snug font-semibold [overflow-wrap:anywhere] text-foreground">
                      {event.title}
                    </h3>
                    {event.place && (
                      <p className="mt-0.5 leading-snug [overflow-wrap:anywhere] text-muted-foreground">
                        {event.place}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <section
          id="onde-estamos"
          aria-labelledby="onde-estamos-titulo"
          className="scroll-mt-20 bg-muted py-14 lg:py-20"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="grid items-start gap-8 lg:grid-cols-12 lg:gap-12">
              <div className="space-y-5 lg:col-span-5">
                <SectionTitle id="onde-estamos-titulo">Onde estamos</SectionTitle>
                {foundation.address && (
                  <div className="flex items-start gap-3">
                    <MapPin className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="text-base font-medium leading-relaxed text-foreground">
                        {foundation.address}
                      </p>
                      {settings.directionsNote && (
                        <p className="leading-relaxed text-muted-foreground">
                          {settings.directionsNote}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {settings.openingHours && (
                  <div className="flex items-start gap-3">
                    <Clock className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                    <p className="text-base leading-relaxed text-foreground">
                      {settings.openingHours}
                    </p>
                  </div>
                )}

                <div className="space-y-1.5 pt-1">
                  {foundation.phone && (
                    <div>
                      {phoneHref ? (
                        <a
                          href={phoneHref}
                          className="inline-flex min-h-11 items-center gap-3 text-base font-medium text-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          <Phone className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                          <span>{foundation.phone}</span>
                        </a>
                      ) : (
                        <span className="inline-flex min-h-11 items-center gap-3 text-base font-medium text-foreground">
                          <Phone className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                          <span>{foundation.phone}</span>
                        </span>
                      )}
                    </div>
                  )}

                  {whatsappHref && (
                    <div>
                      <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center gap-3 text-base font-medium text-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        <MessageCircle
                          className="h-5 w-5 shrink-0 text-primary"
                          aria-hidden="true"
                        />
                        <span>WhatsApp</span>
                        <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                      </a>
                    </div>
                  )}

                  {foundation.email && (
                    <div>
                      <a
                        href={`mailto:${foundation.email}`}
                        className="inline-flex min-h-11 items-center gap-3 [overflow-wrap:anywhere] text-base font-medium text-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        <Mail className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                        <span>{foundation.email}</span>
                      </a>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  {safeMapUrl && (
                    <ButtonLink href={safeMapUrl} variant="primary">
                      Abrir no Google Maps
                    </ButtonLink>
                  )}
                  {safeInstagram && (
                    <ButtonLink href={safeInstagram} variant="outline">
                      Instagram
                    </ButtonLink>
                  )}
                </div>
              </div>

              {foundation.address && (
                <div className="lg:col-span-7">
                  <iframe
                    src={buildMapEmbedUrl(foundation.address)}
                    title="Mapa com a localização da Escolinha JP"
                    loading="lazy"
                    sandbox="allow-scripts allow-same-origin allow-popups"
                    referrerPolicy="strict-origin-when-cross-origin"
                    className="h-[280px] w-full rounded-lg bg-background lg:h-[400px]"
                  />
                </div>
              )}
            </div>
          </div>
        </section>
      </main>

      <SiteFooter name={foundation.name} instagramUrl={settings.instagramUrl} logoSrc={logoSrc} />
    </div>
  );
}
