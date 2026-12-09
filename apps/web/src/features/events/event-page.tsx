import { resultsOpen } from '@escolinha/shared';
import { useLocation, useSearchParams } from 'react-router';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { FormError, LoadingNote } from '@/features/groups/ui-parts';
import { cn } from '@/lib/utils';
import { EventBadges } from './event-badges';
import { EventDetails, type StaffEvent } from './event-details';
import type { EventPageState } from './event-form';
import { BackToEvents, LoadEvent } from './event-load';
import { FamilyAthletes } from './family-athletes';
import { FamilyEvent } from './family-event';
import { BackToAgenda, useAgendaState } from './family-links';
import { ParticipantsTab } from './participants-tab';
import { ResultsTab } from './results-tab';
import { RollCallTab } from './roll-call-tab';

const TABS = [
  { id: 'detalhes', label: 'Detalhes' },
  { id: 'participantes', label: 'Participantes' },
  { id: 'chamada', label: 'Chamada' },
  { id: 'resultados', label: 'Resultados' },
] as const;

function EventScreen({ event }: { event: StaffEvent }) {
  const notice = (useLocation().state as EventPageState | null)?.notice;
  const fromAgenda = useAgendaState();
  const [params, setParams] = useSearchParams();
  // Results are recorded from the event's first day (M7-D17); the roll call exists only on an
  // event that counts for attendance (M7-D32).
  const offered = {
    detalhes: true,
    participantes: true,
    chamada: event.countsForAttendance,
    resultados: resultsOpen(event, new Date()),
  };
  const tabs = TABS.filter((tab) => offered[tab.id]);
  const current = tabs.find((tab) => tab.id === params.get('aba'))?.id ?? 'detalhes';
  return (
    <>
      {fromAgenda ? <BackToAgenda /> : <BackToEvents />}
      <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]">{event.title}</h1>
      <EventBadges event={event} />
      {notice && <FormError>{notice}</FormError>}
      <FamilyAthletes event={event} />
      <div
        role="tablist"
        aria-label="Seções do evento"
        className="flex overflow-x-auto border-b border-border"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`event-tab-${tab.id}`}
            aria-selected={current === tab.id}
            aria-controls={`event-panel-${tab.id}`}
            className={cn(
              'min-h-11 flex-1 border-b-2 px-1 sm:min-w-24 sm:flex-none sm:px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary',
              current === tab.id
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
            onClick={() => setParams({ aba: tab.id }, { replace: true })}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`event-panel-${current}`} aria-labelledby={`event-tab-${current}`}>
        {current === 'detalhes' && <EventDetails event={event} />}
        {current === 'participantes' && <ParticipantsTab event={event} />}
        {current === 'chamada' && <RollCallTab event={event} />}
        {current === 'resultados' && <ResultsTab event={event} />}
      </div>
    </>
  );
}

/** `/eventos/:id`, for everyone: the API decides which view of the event the caller gets. */
export function EventPage() {
  const { status } = useCurrentActor();
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      {status === 'loading' ? (
        <LoadingNote />
      ) : (
        <LoadEvent>
          {(event) =>
            event.view === 'family' ? (
              <FamilyEvent key={event.id} event={event} />
            ) : (
              <EventScreen key={event.id} event={event} />
            )
          }
        </LoadEvent>
      )}
    </div>
  );
}
