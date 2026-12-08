import { rsvpLabels } from '@escolinha/shared';
import { Link } from 'react-router';
import { Card, CardTitle } from '@/components/ui/card';
import { eventPeriod } from '@/features/events/event-time';
import { CANCELLED } from '@/features/events/labels';
import { Badge } from '@/features/groups/ui-parts';
import type { AthleteNotices } from './use-event-notices';

/** Today's events of the athletes the user acts for (M7-D12); nothing when there is none. */
export function TodayCard({ athletes }: { athletes: readonly AthleteNotices[] }) {
  const entries = athletes.flatMap((athlete) =>
    athlete.today.map((entry) => ({ ...entry, athlete })),
  );
  if (entries.length === 0) return null;
  return (
    <Card>
      <section aria-labelledby="today-events" className="flex flex-col gap-2">
        <CardTitle id="today-events">Hoje</CardTitle>
        <ul className="flex flex-col gap-2">
          {entries.map(({ participationId, rsvp, event, athlete }) => (
            <li key={participationId}>
              <Link
                to={`/eventos/${event.id}`}
                state={{ athleteId: athlete.athleteId }}
                className="flex min-h-11 flex-col gap-1 rounded-lg border border-border p-3 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <span className="min-w-0 wrap-anywhere text-base font-semibold text-primary">
                  {event.title}
                </span>{' '}
                <span className="text-muted-foreground">
                  {eventPeriod(event.startsAt, event.endsAt)}
                </span>{' '}
                <span className="min-w-0 wrap-anywhere font-medium">{athlete.name}</span>{' '}
                <span className="flex flex-wrap gap-2">
                  <Badge>{rsvpLabels[rsvp]}</Badge>{' '}
                  {event.cancelledAt !== null && <Badge tone="danger">{CANCELLED}</Badge>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </Card>
  );
}
