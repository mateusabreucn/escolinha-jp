import type { AthleteAgenda } from '@escolinha/api-client';
import { eventTypeLabels, rsvpLabels, travelAuthorizationStatusLabels } from '@escolinha/shared';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { eventPeriod } from '@/features/events/event-time';
import { useJoinEvent } from '@/features/events/family-actions';
import type { AgendaState } from '@/features/events/family-links';
import { ACTION_ERROR, CANCELLED, eventErrorMessage } from '@/features/events/labels';
import { Badge } from '@/features/groups/ui-parts';

export type AgendaEvent = AthleteAgenda['events'][number];

/** An event of the athlete's week: opens its page, and joins it when it is open to join. */
export function EventCard({
  athleteId,
  week,
  event,
}: {
  athleteId: string;
  week: string;
  event: AgendaEvent;
}) {
  const join = useJoinEvent(event.id);
  const state: AgendaState = { athleteId, week };
  const { participation, authorization } = event;

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
      <Link
        to={`/eventos/${event.id}`}
        state={state}
        className="flex min-h-11 flex-col gap-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0 wrap-anywhere text-base font-semibold text-primary">
            {event.title}
          </span>{' '}
          {event.isNew && <Badge tone="accent">Nova</Badge>}
        </span>{' '}
        <span className="text-muted-foreground">{eventPeriod(event.startsAt, event.endsAt)}</span>{' '}
        <span className="flex flex-wrap gap-2">
          <Badge>{eventTypeLabels[event.type]}</Badge>{' '}
          {participation && <Badge>{rsvpLabels[participation.rsvp]}</Badge>}{' '}
          {event.cancelledAt !== null && <Badge tone="danger">{CANCELLED}</Badge>}
        </span>{' '}
        {authorization && (
          <span>
            Autorização de viagem: {travelAuthorizationStatusLabels[authorization.status]}
            {authorization.overdue && ' · Atrasada'}
          </span>
        )}
      </Link>
      {event.canJoin && (
        <Button
          type="button"
          className="self-start"
          aria-label={`Participar de ${event.title}`}
          disabled={join.isPending}
          onClick={() =>
            join.mutate(
              { path: { id: event.id }, body: { athleteId } },
              { onError: (error) => toast.error(eventErrorMessage(error, ACTION_ERROR)) },
            )
          }
        >
          Participar
        </Button>
      )}
    </li>
  );
}
