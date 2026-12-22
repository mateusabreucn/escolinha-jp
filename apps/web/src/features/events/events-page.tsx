import { getApiEventsOptions, type EventListItem } from '@escolinha/api-client';
import {
  can,
  EVENT_TYPES,
  eventPlace,
  eventTypeLabels,
  isValidMonth,
  type EventType,
} from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { CalendarX, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DataList, type DataColumn } from '@/components/ui/data-list';
import { ListEmptyState } from '@/components/ui/empty-state';
import { FilterBar, FilterField } from '@/components/ui/filter-bar';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { currentMonth, monthTitle, shiftMonth } from '@/features/attendance/month-labels';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { canSeeEvents } from './access';
import { EventBadges } from './event-badges';
import { eventPeriod } from './event-time';
import {
  authorizationsToReviewLabel,
  EVENTS_TITLE,
  LIST_ERROR,
  NO_ACCESS,
  participantsLabel,
} from './labels';

const COMPETITION: EventType = 'external_competition';

/** The years `GET /events` accepts. */
const isListableMonth = (month: string) => isValidMonth(month) && month.startsWith('20');

function MonthNavigator({ month, onChange }: { month: string; onChange: (month: string) => void }) {
  const step = (months: number, label: string, icon: ReactNode) => {
    const target = shiftMonth(month, months);
    return (
      <Button
        type="button"
        variant="secondary"
        aria-label={label}
        className="min-w-11"
        disabled={!isListableMonth(target)}
        onClick={() => onChange(target)}
      >
        {icon}
      </Button>
    );
  };
  return (
    <div className="flex items-center justify-between gap-2">
      {step(-1, 'Mês anterior', <ChevronLeft aria-hidden className="size-5" />)}
      <h2 aria-live="polite" className="min-w-0 text-center text-lg font-semibold">
        {monthTitle(month)}
      </h2>
      {step(1, 'Próximo mês', <ChevronRight aria-hidden className="size-5" />)}
    </div>
  );
}

const eventColumns: DataColumn<EventListItem>[] = [
  {
    key: 'title',
    label: 'Evento',
    width: '1.6fr',
    render: (event) => event.title,
  },
  {
    key: 'when',
    label: 'Quando',
    width: '1.4fr',
    slot: 'subtitle',
    wrap: true,
    render: (event) => eventPeriod(event.startsAt, event.endsAt),
  },
  {
    key: 'kind',
    label: 'Tipo',
    width: '1.3fr',
    render: (event) => <EventBadges event={event} />,
  },
  {
    key: 'place',
    label: 'Local',
    width: '1.2fr',
    render: (event) => eventPlace(event) ?? '—',
  },
  {
    key: 'participants',
    label: 'Participantes',
    width: '7.5rem',
    render: (event) =>
      event.participantCount === null ? '—' : participantsLabel(event.participantCount),
  },
];

/** Null for who does not review: the server decides who reads the number. */
const authorizationsColumn: DataColumn<EventListItem> = {
  key: 'authorizations',
  label: 'Autorizações',
  width: '8rem',
  render: (event) =>
    event.authorizationsToReview ? authorizationsToReviewLabel(event.authorizationsToReview) : '—',
};

function EventsList() {
  const { actor } = useCurrentActor();
  const [params, setParams] = useSearchParams();
  const asked = params.get('mes');
  const month = asked !== null && isListableMonth(asked) ? asked : currentMonth();
  const type = EVENT_TYPES.find((value) => value === params.get('tipo'));
  const competitionsOnly = params.get('competicoes') === '1';
  const filter = competitionsOnly ? COMPETITION : type;

  const list = useQuery({
    ...getApiEventsOptions({ query: { month, ...(filter && { type: filter }) } }),
    retry: false,
  });

  function change(name: string, value: string) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === '') next.delete(name);
        else next.set(name, value);
        return next;
      },
      { replace: true },
    );
  }

  function clearFilters() {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('tipo');
        next.delete('competicoes');
        return next;
      },
      { replace: true },
    );
  }

  const noResults = filter !== undefined && list.data?.length === 0;

  let body: ReactNode;
  if (list.isError) {
    body = <RetryNote message={LIST_ERROR} onRetry={() => void list.refetch()} />;
  } else if (list.isPending) {
    body = <LoadingNote />;
  } else if (list.data.length === 0) {
    body = (
      <ListEmptyState
        icon={CalendarX}
        title="Nenhum evento neste mês."
        description="Os eventos marcados para o mês escolhido aparecem aqui."
        hasActiveFilters={filter !== undefined}
        action={
          can(actor, 'events.manage') && (
            <Button asChild>
              <Link to="/eventos/novo">
                <Plus aria-hidden className="size-4" />
                Novo evento
              </Link>
            </Button>
          )
        }
        onClearFilters={clearFilters}
      />
    );
  } else {
    const reviewer = list.data.some((event) => event.authorizationsToReview !== null);
    body = (
      <DataList
        label={EVENTS_TITLE}
        columns={reviewer ? [...eventColumns, authorizationsColumn] : eventColumns}
        items={list.data}
        getKey={(event) => event.id}
        getLabel={(event) => event.title}
        rowHref={(event) => `/eventos/${event.id}`}
      />
    );
  }

  return (
    <>
      <PageHeader
        title={EVENTS_TITLE}
        actions={
          can(actor, 'events.manage') && (
            <Button asChild>
              <Link to="/eventos/novo">
                <Plus aria-hidden className="size-4" />
                Novo evento
              </Link>
            </Button>
          )
        }
      />
      <MonthNavigator month={month} onChange={(next) => change('mes', next)} />
      <FilterBar
        activeCount={(type !== undefined ? 1 : 0) + (competitionsOnly ? 1 : 0)}
        hideClear={noResults}
        onClear={clearFilters}
      >
        <FilterField label="Tipo" id="events-type" className="md:w-64 md:flex-none">
          <Select
            id="events-type"
            disabled={competitionsOnly}
            value={filter ?? ''}
            onChange={(event) => change('tipo', event.target.value)}
          >
            <option value="">Todos</option>
            {EVENT_TYPES.map((value) => (
              <option key={value} value={value}>
                {eventTypeLabels[value]}
              </option>
            ))}
          </Select>
        </FilterField>
        <label className="flex min-h-11 items-center gap-3 text-base md:min-h-control md:text-sm">
          <Checkbox
            checked={competitionsOnly}
            onCheckedChange={(checked) => change('competicoes', checked ? '1' : '')}
          />
          Só competições
        </label>
      </FilterBar>
      {body}
    </>
  );
}

export function EventsPage() {
  const { actor, status } = useCurrentActor();

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      {status === 'loading' ? (
        <>
          <PageHeader title={EVENTS_TITLE} />
          <LoadingNote />
        </>
      ) : canSeeEvents(actor) ? (
        <EventsList />
      ) : (
        <>
          <PageHeader title={EVENTS_TITLE} />
          <p>{NO_ACCESS}</p>
        </>
      )}
    </div>
  );
}
