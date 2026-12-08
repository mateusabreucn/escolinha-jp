import type { EventDetail, EventOwnAthlete } from '@escolinha/api-client';
import { rsvpLabels } from '@escolinha/shared';
import { Button } from '@/components/ui/button';
import { FormError } from '@/features/groups/ui-parts';
import { useAnswer, useJoinEvent, useMarkSeen } from './family-actions';
import { ACTION_ERROR, eventErrorMessage } from './labels';

const STARTED = 'O evento já começou. A resposta não pode mais mudar.';

function Athlete({ event, athlete }: { event: EventDetail; athlete: EventOwnAthlete }) {
  const answer = useAnswer();
  const join = useJoinEvent(event.id);
  const { participation } = athlete;
  const started = Date.parse(event.startsAt) <= Date.now();
  const error = answer.error ?? join.error;

  return (
    <fieldset className="flex min-w-0 flex-col gap-2 rounded-lg border border-border p-3">
      <legend className="px-1 font-semibold [overflow-wrap:anywhere]">{athlete.name}</legend>
      {participation ? (
        <>
          <p className="text-sm">Resposta: {rsvpLabels[participation.rsvp]}</p>
          <div className="grid grid-cols-2 gap-2">
            {(['yes', 'no'] as const).map((rsvp) => (
              <Button
                key={rsvp}
                type="button"
                variant={participation.rsvp === rsvp ? 'default' : 'outline'}
                aria-pressed={participation.rsvp === rsvp}
                disabled={!athlete.canAnswer || started || answer.isPending}
                onClick={() => answer.mutate({ path: { id: participation.id }, body: { rsvp } })}
              >
                {rsvpLabels[rsvp]}
              </Button>
            ))}
          </div>
          {started && event.cancelledAt === null && (
            <p className="text-sm text-muted-foreground">{STARTED}</p>
          )}
        </>
      ) : athlete.canJoin ? (
        <Button
          type="button"
          className="self-start"
          disabled={join.isPending}
          onClick={() =>
            join.mutate({ path: { id: event.id }, body: { athleteId: athlete.athleteId } })
          }
        >
          Participar
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">Não participa deste evento.</p>
      )}
      {error && <FormError>{eventErrorMessage(error, ACTION_ERROR)}</FormError>}
    </fieldset>
  );
}

/**
 * The athletes the caller acts for on this event, in whatever view the API sent: a coach or a
 * manager who is also a guardian answers here too. Showing it marks the event seen.
 */
export function FamilyAthletes({ event }: { event: EventDetail }) {
  useMarkSeen(
    event.id,
    event.athletes.some((athlete) => athlete.participation !== null),
  );
  if (event.athletes.length === 0) return null;
  return (
    <section aria-label="Participação" className="flex flex-col gap-2">
      {event.athletes.map((athlete) => (
        <Athlete key={athlete.athleteId} event={event} athlete={athlete} />
      ))}
    </section>
  );
}
