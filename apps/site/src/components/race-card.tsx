import type { PublicSite } from '@escolinha/api-client';
import { siteRaceStatus } from '@escolinha/shared';
import Image from 'next/image';
import { formatDayMonth, isSafeExternalUrl } from '@/lib/format';
import { ButtonLink } from './button-link';

export type PublicSiteRace = PublicSite['races'][number];

export interface RaceCardProps {
  race: PublicSiteRace;
  now?: Date;
}

/** One race of the circuit: the photo beside the text on a phone, above it from `md` up. */
export function RaceCard({ race, now }: RaceCardProps) {
  const status = siteRaceStatus(
    { raceDate: race.raceDate, registrationUrl: race.registrationUrl },
    now ?? new Date(),
  );
  const safeRegistrationUrl = isSafeExternalUrl(race.registrationUrl) ? race.registrationUrl : null;
  const locationLine = race.place ? `${race.city}, ${race.place}` : race.city;

  return (
    <article className="grid grid-cols-[7rem_minmax(0,1fr)] items-start gap-x-4 md:flex md:flex-col md:items-stretch">
      <Image
        src={race.imageUrl}
        alt={`${race.title} em ${race.city}`}
        width={800}
        height={600}
        sizes="(min-width: 1024px) 400px, (min-width: 768px) 60vw, 260px"
        className="aspect-square w-full rounded-lg bg-muted object-cover md:aspect-[4/3]"
      />

      <div className="min-w-0 md:mt-4">
        <time
          dateTime={race.raceDate}
          className={`font-display block text-[2.125rem] leading-none font-extrabold tracking-tight lg:text-[2.5rem] ${
            status === 'closed' ? 'text-muted-foreground' : 'text-foreground'
          }`}
        >
          {formatDayMonth(race.raceDate)}
        </time>
        <h3 className="mt-1.5 font-sans text-lg leading-snug font-semibold [overflow-wrap:anywhere] text-foreground">
          {race.title}
        </h3>
        <p className="mt-0.5 leading-snug [overflow-wrap:anywhere] text-muted-foreground">
          {locationLine}
        </p>
        {race.note && (
          <p className="mt-1.5 leading-snug [overflow-wrap:anywhere] text-foreground">
            {race.note}
          </p>
        )}

        <div className="mt-2 md:mt-3">
          {status === 'open' && safeRegistrationUrl ? (
            <ButtonLink href={safeRegistrationUrl} variant="primary" className="w-full sm:w-auto">
              Inscreva-se<span className="sr-only"> na corrida {race.title}</span>
            </ButtonLink>
          ) : (
            <p className="font-semibold text-muted-foreground">
              {status === 'closed' ? 'Encerrada' : 'Inscrições em breve'}
            </p>
          )}
        </div>
      </div>
    </article>
  );
}
