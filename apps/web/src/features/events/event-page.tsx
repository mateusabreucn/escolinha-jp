import { resultsOpen } from '@escolinha/shared';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { Page } from '@/components/ui/page';
import { TabBar } from '@/components/ui/tab-bar';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LoadingNote } from '@/features/groups/ui-parts';
import { canSeeEvents } from './access';
import { EventBadges } from './event-badges';
import { EventDetails, type StaffEvent } from './event-details';
import { BACK_TO_EVENTS, LoadEvent } from './event-load';
import { FamilyAthletes } from './family-athletes';
import { FamilyEvent } from './family-event';
import { useAgendaState, useBackToAgenda } from './family-links';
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
  const fromAgenda = useAgendaState();
  const agenda = useBackToAgenda();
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
    <Page
      title={event.title}
      back={fromAgenda ? agenda : BACK_TO_EVENTS}
      description={<EventBadges event={event} />}
      toolbar={
        <TabBar
          label="Seções do evento"
          prefix="event"
          tabs={tabs}
          current={current}
          onSelect={(id) => setParams({ aba: id }, { replace: true })}
        />
      }
    >
      <FamilyAthletes event={event} />
      <div
        role="tabpanel"
        id={`event-panel-${current}`}
        aria-labelledby={`event-tab-${current}`}
        className="flex flex-1 flex-col gap-4"
      >
        {current === 'detalhes' && <EventDetails event={event} />}
        {current === 'participantes' && <ParticipantsTab event={event} />}
        {current === 'chamada' && <RollCallTab event={event} />}
        {current === 'resultados' && <ResultsTab event={event} />}
      </div>
    </Page>
  );
}

/** The page while the event is not on screen: loading, missing or refused. */
function EventFrame({ children }: { children: ReactNode }) {
  const { actor } = useCurrentActor();
  const agenda = useBackToAgenda();
  return (
    <Page title="Evento" back={canSeeEvents(actor) ? BACK_TO_EVENTS : agenda}>
      {children}
    </Page>
  );
}

/** `/eventos/:id`, for everyone: the API decides which view of the event the caller gets. */
export function EventPage() {
  const { status } = useCurrentActor();
  const frame = (note: ReactNode) => <EventFrame>{note}</EventFrame>;
  if (status === 'loading') return frame(<LoadingNote />);
  return (
    <LoadEvent frame={frame}>
      {(event) =>
        event.view === 'family' ? (
          <FamilyEvent key={event.id} event={event} />
        ) : (
          <EventScreen key={event.id} event={event} />
        )
      }
    </LoadEvent>
  );
}
