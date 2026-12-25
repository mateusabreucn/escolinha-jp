import type { PublicSite } from '@escolinha/api-client';
import { ArrowDown } from 'lucide-react';
import Image from 'next/image';
import { formatDayMonth, isSafeExternalUrl } from '@/lib/format';
import { heroRaceSize, type HeroRaceSize } from '@/lib/home';
import { ButtonLink } from './button-link';

export interface HeroProps {
  headline: string;
  subline: string | null;
  imageUrl: string | null;
  imageAlt: string;
  circuitYear: number;
  /** The next race, or `null` when there is none to announce. */
  race: PublicSite['races'][number] | null;
  /** The circuit section is on the page, so the hero may point to it. */
  hasCircuit: boolean;
}

// `min(rem, vw)` keeps the longest date ("28 de setembro") on one line down to a 320 px phone.
const TITLE_SIZE: Record<HeroRaceSize, string> = {
  xl: 'text-[min(4.5rem,20vw)] lg:text-[min(6.5rem,8.1vw)]',
  lg: 'text-[min(3rem,13.3vw)] lg:text-[min(4rem,5vw)]',
  md: 'text-[2.125rem] lg:text-5xl',
  sm: 'text-[1.625rem] lg:text-4xl',
};

function dateSize(size: HeroRaceSize, date: string): string {
  if (size !== 'xl') return 'text-[min(3rem,13.3vw)] lg:text-[min(4.5rem,5.6vw)]';
  return date.length <= 12
    ? 'text-[min(3.75rem,16.6vw)] lg:text-[min(6.5rem,8.1vw)]'
    : 'text-[min(3.25rem,14.4vw)] lg:text-[min(5.25rem,6.5vw)]';
}

/**
 * The first screen: the next race with its date and "Inscreva-se", or the headline when there is no
 * race to announce. The text sits on a solid panel and never on the photo, so any photo sent in the
 * hub stays readable and keeps its own colours.
 */
export function Hero({
  headline,
  subline,
  imageUrl,
  imageAlt,
  circuitYear,
  race,
  hasCircuit,
}: HeroProps) {
  const size = race ? heroRaceSize(race.title) : null;
  const date = race ? formatDayMonth(race.raceDate) : '';
  const registrationUrl =
    race && isSafeExternalUrl(race.registrationUrl) ? race.registrationUrl : null;
  const longTitle = size === 'md' || size === 'sm';

  return (
    <section
      id="inicio"
      className={`flex flex-col overflow-hidden bg-surface-inverse text-surface-inverse-foreground lg:grid lg:items-center ${
        imageUrl
          ? 'lg:min-h-[560px] lg:grid-cols-[minmax(1.5rem,1fr)_minmax(0,33rem)_minmax(0,36rem)_minmax(1.5rem,1fr)]'
          : 'lg:min-h-[460px] lg:grid-cols-[minmax(1.5rem,1fr)_minmax(0,69rem)_minmax(1.5rem,1fr)]'
      }`}
    >
      <div
        className={`px-4 pb-8 sm:px-6 lg:col-start-2 lg:row-start-1 lg:px-0 lg:py-12 ${imageUrl ? 'pt-5' : 'pt-12'}`}
      >
        {race && size ? (
          <>
            <h1 className="font-display max-w-[34ch] text-[1.375rem] leading-[1.12] font-extrabold text-balance [overflow-wrap:anywhere] lg:text-3xl lg:leading-[1.1]">
              {headline}
            </h1>
            <p className="mt-4 text-base font-medium lg:mt-7 lg:text-lg">
              Circuito de Corridas de Rua {circuitYear}
            </p>
            <p className="font-display mt-1 font-black tracking-tight italic">
              <span
                className={`block pb-[0.08em] leading-[0.95] text-balance [overflow-wrap:anywhere] ${TITLE_SIZE[size]}`}
              >
                {race.title}
              </span>
              <time
                dateTime={race.raceDate}
                className={`text-accent-on-inverse block pb-[0.08em] leading-[0.95] ${dateSize(size, date)}`}
              >
                {date}
              </time>
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 lg:mt-6">
              {registrationUrl ? (
                <ButtonLink
                  href={registrationUrl}
                  variant="accent"
                  size="lg"
                  className="w-full sm:w-auto"
                >
                  Inscreva-se<span className="sr-only"> na corrida {race.title}</span>
                </ButtonLink>
              ) : (
                <span className="inline-flex min-h-11 items-center text-lg font-semibold">
                  Inscrições em breve
                </span>
              )}
              <a
                href="#circuito"
                className="inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span>Ver todas as etapas</span>
                <ArrowDown className="h-4 w-4 shrink-0" aria-hidden="true" />
              </a>
            </div>
            {subline && (
              <p className="mt-3 max-w-[52ch] leading-relaxed [overflow-wrap:anywhere] lg:mt-5">
                {subline}
              </p>
            )}
          </>
        ) : (
          <>
            <h1
              className={`font-display max-w-[20ch] pb-[0.08em] leading-[1.02] font-black tracking-tight text-balance italic [overflow-wrap:anywhere] ${
                headline.length <= 48 ? 'text-[2.75rem] lg:text-7xl' : 'text-4xl lg:text-6xl'
              }`}
            >
              {headline}
            </h1>
            {subline && (
              <p className="mt-4 max-w-[52ch] text-lg leading-relaxed [overflow-wrap:anywhere]">
                {subline}
              </p>
            )}
            <div className="mt-6">
              {hasCircuit ? (
                <ButtonLink href="#circuito" variant="accent" size="lg">
                  Ver o circuito {circuitYear}
                </ButtonLink>
              ) : (
                <ButtonLink href="#onde-estamos" variant="accent" size="lg">
                  Onde estamos
                </ButtonLink>
              )}
            </div>
          </>
        )}
      </div>

      {imageUrl && (
        // The crop leans to the right: the runner of the current photo stands there, and a centred
        // subject or a group still fits. Phones get a shorter photo when the race title is long.
        <div
          className={`relative order-first overflow-hidden [clip-path:polygon(0_0,100%_0,100%_calc(100%-1.75rem),0_100%)] sm:h-80 lg:order-none lg:col-span-2 lg:col-start-3 lg:row-start-1 lg:h-auto lg:self-stretch lg:[clip-path:polygon(4.5rem_0,100%_0,100%_100%,0_100%)] ${
            longTitle ? 'h-[clamp(7rem,20svh,10rem)]' : 'h-[clamp(8.5rem,29svh,13.5rem)]'
          }`}
        >
          <Image
            src={imageUrl}
            alt={imageAlt}
            fill
            priority
            sizes="(min-width: 1024px) 1200px, 130vw"
            className="hero-photo object-cover object-[88%_30%]"
          />
        </div>
      )}
    </section>
  );
}
