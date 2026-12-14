import type { PublicSite } from '@escolinha/api-client';
import { SITE_PARTNER_KINDS } from '@escolinha/shared';
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Calendar,
  Clock,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import {
  buildMapEmbedUrl,
  formatEventPeriod,
  formatFullDate,
  formatPhoneHref,
  formatWhatsappHref,
  isSafeExternalUrl,
  PARTNER_KIND_LABELS,
  POST_TYPE_LABELS,
} from '@/lib/format';
import { MarkdownView } from './markdown-view';
import { RaceCard } from './race-card';
import { Reveal } from './reveal';
import { SiteFooter } from './site-footer';
import { SiteHeader, type SiteNavItem } from './site-header';

export interface HomeViewProps {
  site: PublicSite;
  now?: Date;
  logoSrc?: string;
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

  const heroHeadline = settings.heroHeadline ?? foundation.name ?? 'Escolinha JP';
  const partnerGroups = SITE_PARTNER_KINDS.map((kind) => ({
    kind,
    label: PARTNER_KIND_LABELS[kind],
    items: partners.filter((partner) => partner.kind === kind),
  })).filter((group) => group.items.length > 0);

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
        {/* 1. HERO */}
        <section
          id="inicio"
          className="relative isolate flex min-h-[520px] items-end bg-surface-inverse text-surface-inverse-foreground lg:min-h-[600px]"
        >
          {settings.heroImageUrl && (
            <>
              <Image
                src={settings.heroImageUrl}
                alt={heroHeadline}
                fill
                priority
                sizes="100vw"
                className="-z-20 object-cover object-center"
              />
              <div aria-hidden="true" className="absolute inset-0 -z-10 bg-surface-inverse/75" />
            </>
          )}

          <div className="mx-auto w-full max-w-6xl px-4 pt-20 pb-14 sm:px-6 lg:pt-24 lg:pb-20">
            <div className="max-w-2xl space-y-5">
              <div className="h-1.5 w-14 rounded-full bg-accent" aria-hidden="true" />
              <h1 className="font-display pb-1 text-4xl font-extrabold italic leading-[1.08] tracking-tight text-surface-inverse-foreground sm:text-5xl lg:text-6xl">
                {heroHeadline}
              </h1>
              {settings.heroSubline && (
                <p className="max-w-[54ch] text-lg leading-relaxed text-surface-inverse-foreground/90 sm:text-xl">
                  {settings.heroSubline}
                </p>
              )}
              <div className="pt-2">
                {hasRaces ? (
                  <a
                    href="#circuito"
                    className="inline-flex min-h-12 items-center gap-2 rounded-md bg-accent px-6 text-base font-bold whitespace-nowrap text-accent-foreground transition-[transform,opacity] hover:opacity-90 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
                  >
                    <span>Ver o circuito {settings.activeCircuitYear}</span>
                    <ArrowDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </a>
                ) : (
                  <a
                    href="#onde-estamos"
                    className="inline-flex min-h-12 items-center gap-2 rounded-md bg-accent px-6 text-base font-bold whitespace-nowrap text-accent-foreground transition-[transform,opacity] hover:opacity-90 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
                  >
                    <span>Onde estamos</span>
                    <ArrowDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 2. CIRCUITO */}
        {hasRaces && (
          <section
            id="circuito"
            aria-labelledby="circuito-titulo"
            className="scroll-mt-20 bg-background py-16 lg:py-24"
          >
            <Reveal className="mx-auto max-w-6xl px-4 sm:px-6">
              <div className="mb-10 max-w-2xl space-y-2">
                <h2
                  id="circuito-titulo"
                  className="font-display text-3xl font-extrabold tracking-tight text-primary sm:text-4xl lg:text-5xl"
                >
                  Circuito de Corridas de Rua {settings.activeCircuitYear}
                </h2>
                <p className="text-base leading-relaxed text-muted-foreground">
                  Confira as etapas da temporada e garanta sua vaga diretamente na página de
                  inscrição.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:gap-8">
                {races.map((race) => (
                  <RaceCard key={race.id} race={race} now={now} />
                ))}
              </div>
            </Reveal>
          </section>
        )}

        {/* 3. QUEM SOMOS */}
        {hasAbout && (
          <section
            id="quem-somos"
            aria-labelledby="quem-somos-titulo"
            className="scroll-mt-20 bg-muted py-16 lg:py-24"
          >
            <Reveal className="mx-auto max-w-6xl space-y-12 px-4 sm:px-6">
              <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-12">
                <div
                  className={
                    settings.aboutImageUrl ? 'space-y-6 lg:col-span-7' : 'space-y-6 lg:col-span-12'
                  }
                >
                  <h2
                    id="quem-somos-titulo"
                    className="font-display text-3xl font-extrabold tracking-tight text-primary sm:text-4xl lg:text-5xl"
                  >
                    Quem somos
                  </h2>
                  <MarkdownView tree={settings.aboutText} className="max-w-[65ch]" />
                  {foundation.cbatClubCode && (
                    <p className="border-l-4 border-primary pl-4 text-base font-semibold text-primary">
                      Filiada à CBAt, código {foundation.cbatClubCode}
                    </p>
                  )}
                </div>

                {settings.aboutImageUrl && (
                  <div className="lg:col-span-5">
                    <div className="overflow-hidden rounded-lg border border-border bg-background shadow-[var(--shadow-md)]">
                      <Image
                        src={settings.aboutImageUrl}
                        alt={foundation.name ?? 'Escolinha JP'}
                        width={800}
                        height={600}
                        sizes="(min-width: 1024px) 42vw, 100vw"
                        className="aspect-[4/3] w-full object-cover"
                      />
                    </div>
                  </div>
                )}
              </div>

              {settings.aboutNumbers.length > 0 && (
                <dl className="grid grid-cols-2 gap-6 border-t border-border pt-10 lg:grid-cols-4">
                  {settings.aboutNumbers.map((item) => (
                    <div key={`${item.value}-${item.label}`} className="flex flex-col gap-1">
                      <dt className="order-2 text-sm leading-snug text-muted-foreground">
                        {item.label}
                      </dt>
                      <dd className="font-display order-1 text-3xl font-extrabold tracking-tight text-primary sm:text-4xl">
                        {item.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </Reveal>
          </section>
        )}

        {/* 4. PARCEIROS */}
        {hasPartners && (
          <section
            id="parceiros"
            aria-labelledby="parceiros-titulo"
            className="scroll-mt-20 bg-background py-16 lg:py-24"
          >
            <Reveal className="mx-auto max-w-6xl space-y-10 px-4 sm:px-6">
              <div className="max-w-2xl space-y-2">
                <h2
                  id="parceiros-titulo"
                  className="font-display text-3xl font-extrabold tracking-tight text-primary sm:text-4xl lg:text-5xl"
                >
                  Parceiros
                </h2>
                <p className="text-base leading-relaxed text-muted-foreground">
                  Instituições e empresas que apoiam o atletismo e o circuito de corridas em Rio
                  Verde.
                </p>
              </div>

              <div className="space-y-8">
                {partnerGroups.map((group) => (
                  <div
                    key={group.kind}
                    className="space-y-3 border-t border-border pt-6 first:border-t-0 first:pt-0"
                  >
                    <h3 className="font-display text-xl font-bold tracking-tight text-foreground">
                      {group.label}
                    </h3>
                    <div className="flex flex-wrap items-center gap-4">
                      {group.items.map((partner) => {
                        const safeLink = isSafeExternalUrl(partner.linkUrl)
                          ? partner.linkUrl
                          : null;
                        const logo = (
                          <Image
                            src={partner.logoUrl}
                            alt={partner.name}
                            width={160}
                            height={72}
                            sizes="160px"
                            className="max-h-14 w-auto object-contain"
                          />
                        );

                        if (safeLink) {
                          return (
                            <a
                              key={partner.id}
                              href={safeLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={partner.name}
                              className="flex h-20 min-w-[136px] max-w-[184px] items-center justify-center rounded-md border border-border bg-background p-3 transition-[transform,border-color] hover:border-primary active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
                            >
                              {logo}
                            </a>
                          );
                        }

                        return (
                          <div
                            key={partner.id}
                            className="flex h-20 min-w-[136px] max-w-[184px] items-center justify-center rounded-md border border-border bg-background p-3"
                          >
                            {logo}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </Reveal>
          </section>
        )}

        {/* 5. NOVIDADES */}
        {hasNews && (
          <section
            id="novidades"
            aria-labelledby="novidades-titulo"
            className="scroll-mt-20 bg-muted py-16 lg:py-24"
          >
            <Reveal className="mx-auto max-w-6xl space-y-10 px-4 sm:px-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <h2
                  id="novidades-titulo"
                  className="font-display text-3xl font-extrabold tracking-tight text-primary sm:text-4xl lg:text-5xl"
                >
                  Novidades
                </h2>
                <Link
                  href="/novidades"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-base font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span>Ver todas</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
                {news.slice(0, 3).map((post) => {
                  const cover = post.images[0];
                  return (
                    <article
                      key={post.id}
                      className="flex flex-col overflow-hidden rounded-lg border border-border bg-background shadow-[var(--shadow-sm)]"
                    >
                      {cover && (
                        <div className="relative aspect-[16/10] w-full overflow-hidden bg-muted">
                          <Image
                            src={cover.url}
                            alt={cover.caption ?? post.title}
                            width={640}
                            height={400}
                            sizes="(min-width: 768px) 33vw, 100vw"
                            className="h-full w-full object-cover"
                          />
                        </div>
                      )}
                      <div className="flex flex-1 flex-col gap-3 p-5">
                        <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-muted-foreground">
                          <span className="rounded bg-accent px-2 py-0.5 text-accent-foreground">
                            {POST_TYPE_LABELS[post.type]}
                          </span>
                          <time dateTime={post.day}>{formatFullDate(post.day)}</time>
                        </div>
                        <h3 className="font-display text-2xl font-bold leading-snug text-foreground">
                          <Link
                            href={`/novidades/${post.id}`}
                            className="hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                          >
                            {post.title}
                          </Link>
                        </h3>
                      </div>
                    </article>
                  );
                })}
              </div>
            </Reveal>
          </section>
        )}

        {/* 6. PRÓXIMOS EVENTOS */}
        {hasEvents && (
          <section
            id="eventos"
            aria-labelledby="eventos-titulo"
            className="scroll-mt-20 bg-background py-16 lg:py-24"
          >
            <Reveal className="mx-auto max-w-6xl space-y-8 px-4 sm:px-6">
              <h2
                id="eventos-titulo"
                className="font-display text-3xl font-extrabold tracking-tight text-primary sm:text-4xl lg:text-5xl"
              >
                Próximos eventos
              </h2>

              <ul className="divide-y divide-border border-y border-border">
                {events.slice(0, 4).map((event) => (
                  <li
                    key={event.id}
                    className="flex flex-col gap-2 py-5 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
                  >
                    <div className="space-y-1">
                      <h3 className="font-display text-2xl font-bold tracking-tight text-foreground">
                        {event.title}
                      </h3>
                      {event.place && (
                        <p className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                          <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                          <span>{event.place}</span>
                        </p>
                      )}
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-primary">
                      <Calendar className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <time dateTime={event.firstDay}>
                        {formatEventPeriod(event.firstDay, event.lastDay)}
                      </time>
                    </span>
                  </li>
                ))}
              </ul>
            </Reveal>
          </section>
        )}

        {/* 7. ONDE ESTAMOS */}
        <section
          id="onde-estamos"
          aria-labelledby="onde-estamos-titulo"
          className="scroll-mt-20 bg-muted py-16 lg:py-24"
        >
          <Reveal className="mx-auto max-w-6xl space-y-10 px-4 sm:px-6">
            <h2
              id="onde-estamos-titulo"
              className="font-display text-3xl font-extrabold tracking-tight text-primary sm:text-4xl lg:text-5xl"
            >
              Onde estamos
            </h2>

            <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
              <div className="space-y-5 lg:col-span-5">
                {foundation.address && (
                  <div className="flex items-start gap-3">
                    <MapPin className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="text-base font-medium leading-relaxed text-foreground">
                        {foundation.address}
                      </p>
                      {settings.directionsNote && (
                        <p className="text-sm leading-relaxed text-muted-foreground">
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
                    <a
                      href={safeMapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-5 text-base font-semibold whitespace-nowrap text-primary-foreground transition-[transform,opacity] hover:opacity-90 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
                    >
                      <span>Abrir no Google Maps</span>
                      <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </a>
                  )}

                  {safeInstagram && (
                    <a
                      href={safeInstagram}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border bg-background px-5 text-base font-semibold whitespace-nowrap text-foreground transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <span>Instagram</span>
                      <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </a>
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
                    className="h-[320px] w-full rounded-lg border border-border bg-background sm:h-[380px]"
                  />
                </div>
              )}
            </div>
          </Reveal>
        </section>
      </main>

      <SiteFooter foundation={foundation} instagramUrl={settings.instagramUrl} logoSrc={logoSrc} />
    </div>
  );
}
