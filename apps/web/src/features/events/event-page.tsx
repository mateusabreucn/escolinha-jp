import { useLocation } from 'react-router';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { FormError, LoadingNote } from '@/features/groups/ui-parts';
import { canSeeEvents } from './access';
import { EventBadges } from './event-badges';
import { EventDetails, type StaffEvent } from './event-details';
import type { EventPageState } from './event-form';
import { BackToEvents, LoadEvent } from './event-load';
import { NO_ACCESS } from './labels';

function EventScreen({ event }: { event: StaffEvent }) {
  const notice = (useLocation().state as EventPageState | null)?.notice;
  return (
    <>
      <BackToEvents />
      <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]">{event.title}</h1>
      <EventBadges event={event} />
      {notice && <FormError>{notice}</FormError>}
      {/* One tab for now; participants, roll call and results add theirs. */}
      <div role="tablist" aria-label="Seções do evento" className="flex border-b border-border">
        <button
          type="button"
          role="tab"
          id="event-tab-details"
          aria-selected="true"
          aria-controls="event-panel-details"
          className="min-h-11 min-w-24 border-b-2 border-primary px-4 text-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
        >
          Detalhes
        </button>
      </div>
      <div role="tabpanel" id="event-panel-details" aria-labelledby="event-tab-details">
        <EventDetails event={event} />
      </div>
    </>
  );
}

export function EventPage() {
  const { actor, status } = useCurrentActor();
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      {status === 'loading' ? (
        <LoadingNote />
      ) : canSeeEvents(actor) ? (
        <LoadEvent>
          {(event) =>
            event.view === 'family' ? <p>{NO_ACCESS}</p> : <EventScreen event={event} />
          }
        </LoadEvent>
      ) : (
        <p>{NO_ACCESS}</p>
      )}
    </div>
  );
}
