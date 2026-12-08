import { Link } from 'react-router';
import { eventPeriod } from '@/features/events/event-time';
import type { AgendaState } from '@/features/events/family-links';
import { CANCELLED } from '@/features/events/labels';
import { Badge, RetryNote } from '@/features/groups/ui-parts';
import { useEventNotices, type AthleteNotices } from './use-event-notices';

const TITLE = 'Convocações e avisos';
const NOTICES_ERROR = 'Não foi possível carregar os avisos.';
const ANSWER = 'Responda: Vou ou Não vou';
// The athlete's own login cannot send it (M7-D11): state who does instead of asking.
const AUTHORIZATION = 'Falta a autorização de viagem. Quem envia é um responsável.';

interface Notice {
  event: AthleteNotices['today'][number]['event'];
  today: boolean;
  unseen: boolean;
  actions: AthleteNotices['actions'][number]['kind'][];
}

/** One entry per event, today's first, then by start. */
function byEvent({ today, unseen, actions }: AthleteNotices): Notice[] {
  const notices = new Map<string, Notice>();
  const of = (event: Notice['event']) => {
    const notice = notices.get(event.id) ?? { event, today: false, unseen: false, actions: [] };
    notices.set(event.id, notice);
    return notice;
  };
  for (const { event } of today) of(event).today = true;
  for (const { event } of unseen) of(event).unseen = true;
  for (const { event, kind } of actions) of(event).actions.push(kind);
  return [...notices.values()].sort(
    (a, b) => Number(b.today) - Number(a.today) || a.event.startsAt.localeCompare(b.event.startsAt),
  );
}

/** The block at the top of the Agenda (M7-D12); nothing when nothing waits. */
export function EventNoticesBlock({ athleteId, week }: { athleteId: string; week: string }) {
  const query = useEventNotices({ refetchOnMount: 'always' });
  if (query.data === undefined) {
    return query.isError ? (
      <RetryNote message={NOTICES_ERROR} onRetry={() => void query.refetch()} />
    ) : null;
  }
  const athlete = query.data.athletes.find((entry) => entry.athleteId === athleteId);
  const notices = athlete ? byEvent(athlete) : [];
  if (notices.length === 0) return null;
  const state: AgendaState = { athleteId, week };

  return (
    <section aria-labelledby="event-notices" className="flex flex-col gap-2">
      <h2 id="event-notices" className="text-lg font-semibold">
        {TITLE}
      </h2>
      <ul className="flex flex-col gap-2">
        {notices.map(({ event, today, unseen, actions }) => (
          <li key={event.id}>
            <Link
              to={`/eventos/${event.id}`}
              state={state}
              className="flex min-h-11 flex-col gap-1 rounded-lg border border-primary p-3 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span className="min-w-0 wrap-anywhere text-base font-semibold text-primary">
                {event.title}
              </span>{' '}
              <span className="text-muted-foreground">
                {eventPeriod(event.startsAt, event.endsAt)}
              </span>{' '}
              <span className="flex flex-wrap gap-2">
                {today && <Badge tone="accent">Hoje</Badge>}{' '}
                {unseen && <Badge tone="accent">Nova convocação</Badge>}{' '}
                {event.cancelledAt !== null && <Badge tone="danger">{CANCELLED}</Badge>}
              </span>{' '}
              {actions.includes('rsvp') && <span className="font-medium">{ANSWER}</span>}{' '}
              {actions.includes('travel_authorization') && (
                <span className="font-medium">{AUTHORIZATION}</span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
