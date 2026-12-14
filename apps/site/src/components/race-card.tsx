import type { PublicSite } from '@escolinha/api-client';
import { siteRaceStatus } from '@escolinha/shared';
import { ArrowUpRight, Calendar, MapPin } from 'lucide-react';
import Image from 'next/image';
import { formatShortDay, isSafeExternalUrl } from '@/lib/format';

export type PublicSiteRace = PublicSite['races'][number];

export interface RaceCardProps {
  race: PublicSiteRace;
  now?: Date;
}

export function RaceCard({ race, now }: RaceCardProps) {
  const status = siteRaceStatus(
    { raceDate: race.raceDate, registrationUrl: race.registrationUrl },
    now ?? new Date(),
  );
  const safeRegistrationUrl = isSafeExternalUrl(race.registrationUrl) ? race.registrationUrl : null;
  const locationLine = race.place ? `${race.city}, ${race.place}` : race.city;

  return (
    <article className="flex flex-col overflow-hidden rounded-lg border border-border bg-background shadow-[var(--shadow-sm)]">
      <div className="relative aspect-[16/9] w-full overflow-hidden bg-muted">
        <Image
          src={race.imageUrl}
          alt={`${race.title} em ${race.city}`}
          width={800}
          height={450}
          sizes="(min-width: 768px) 50vw, 100vw"
          className="h-full w-full object-cover"
        />
      </div>

      <div className="flex flex-1 flex-col gap-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm font-medium text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 text-primary">
            <Calendar className="h-4 w-4 shrink-0" aria-hidden="true" />
            <time dateTime={race.raceDate}>{formatShortDay(race.raceDate)}</time>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{locationLine}</span>
          </span>
        </div>

        <div className="space-y-2">
          <h3 className="font-display text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
            {race.title}
          </h3>
          {race.note && (
            <p className="text-base leading-relaxed text-muted-foreground">{race.note}</p>
          )}
        </div>

        <div className="mt-auto pt-2">
          {status === 'open' && safeRegistrationUrl ? (
            <a
              href={safeRegistrationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-primary px-5 text-base font-semibold whitespace-nowrap text-primary-foreground transition-[transform,opacity] hover:opacity-90 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
            >
              <span>Inscreva-se</span>
              <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </a>
          ) : status === 'soon' ? (
            <span className="inline-flex min-h-11 items-center rounded-md bg-muted px-4 text-sm font-semibold text-foreground">
              Inscrições em breve
            </span>
          ) : (
            <span className="inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm font-semibold text-muted-foreground">
              Encerrada
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
