import { currentIsoWeek, eventFirstDay, isoWeekRange, isValidIsoWeek } from '@escolinha/shared';
import { CalendarX } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { NewsBadge, newCommentsLabel, newsLabel } from '@/components/news-badge';
import { EmptyState } from '@/components/ui/empty-state';
import { PageToolbar } from '@/components/ui/page';
import { wallTimeOf } from '@/features/events/event-time';
import { Badge, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { locationName, timeRange } from '@/features/trainings/assignment-labels';
import { WeekDays, WeekNavigator } from '@/features/trainings/week-view';
import { cn } from '@/lib/utils';
import { EventCard, type AgendaEvent } from './event-card';
import { EventNoticesBlock } from './event-notices';
import { groupName } from './training-labels';
import { TrainingView, type WeekTraining } from './training-view';
import { useAthleteAgenda } from './use-athlete-agenda';
import { useAthleteNews } from './use-athlete-news';
import { useAthleteWeek } from './use-athlete-week';
import { eventNewsCount, useEventNotices } from './use-event-notices';

const LOAD_ERROR = 'Não foi possível carregar os treinos.';
const EVENTS_ERROR = 'Não foi possível carregar os eventos.';
const NOTHING = 'Nada na agenda desta semana.';

const linkClass =
  'flex min-h-11 items-center self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

const searchFor = (week: string, assignmentId?: string) =>
  `?aba=agenda&week=${week}${assignmentId ? `&treino=${assignmentId}` : ''}`;

function TrainingCard({ week, assignment }: { week: string; assignment: WeekTraining }) {
  return (
    <li>
      <Link
        to={{ search: searchFor(week, assignment.id) }}
        className="flex min-h-11 flex-col gap-1 rounded-lg border border-border p-3 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0 wrap-anywhere text-base font-semibold text-primary">
            {assignment.training.title}
          </span>{' '}
          {!assignment.seen && <Badge tone="accent">Novo</Badge>}
        </span>{' '}
        <span className="min-w-0 wrap-anywhere font-medium">{groupName(assignment)}</span>{' '}
        <span className="flex flex-wrap gap-x-3 text-muted-foreground">
          <span>{timeRange(assignment)}</span>{' '}
          <span className="min-w-0 wrap-anywhere">{locationName(assignment)}</span>
        </span>{' '}
        <span className="flex flex-wrap items-center gap-2">
          <Badge>{assignment.feedback ? 'Respondido' : 'Sem resposta'}</Badge>{' '}
          {assignment.unreadComments > 0 && (
            <Badge tone="accent">{newCommentsLabel(assignment.unreadComments)}</Badge>
          )}
        </span>
      </Link>
    </li>
  );
}

/**
 * The count on the "Agenda" tab: the training news of the 14 days back and 7 ahead, whatever week
 * is on screen, plus the event actions and new convocations (M7-D12, DEV-178).
 */
export function AgendaNews({ athleteId }: { athleteId: string }) {
  const news = useAthleteNews(athleteId);
  const notices = useEventNotices();
  const count = (news.data?.total ?? 0) + eventNewsCount(notices.data, athleteId);
  return <NewsBadge count={count} label={newsLabel(count)} className="ml-1" />;
}

type Entry = { id: string; date: string; startTime: string | null } & (
  { training: WeekTraining } | { event: AgendaEvent }
);

/** Trainings and events as one list. An event that began before the week sits on its Monday. */
function agendaEntries(week: string, trainings: WeekTraining[], events: AgendaEvent[]): Entry[] {
  const monday = isoWeekRange(week).start;
  return [
    ...trainings.map((training) => ({
      id: training.id,
      date: training.date,
      startTime: training.startTime,
      training,
    })),
    ...events.map((event) => {
      const first = eventFirstDay(event);
      return {
        id: event.id,
        date: first < monday ? monday : first,
        startTime: first < monday ? '00:00' : wallTimeOf(event.startsAt).time,
        event,
      };
    }),
  ];
}

/**
 * "Minha área" → "Agenda" (M7-D14): the notices, the athlete's week with trainings and events,
 * and one training of it when the address names one (`?aba=agenda&week=…&treino=…`).
 */
export function AgendaTab({ athleteId }: { athleteId: string }) {
  const [params, setParams] = useSearchParams();
  const current = currentIsoWeek(new Date());
  const asked = params.get('week');
  const named = asked !== null && isValidIsoWeek(asked);
  // Without a week in the address the tab opens on the first week with news (DEV-178), or on the
  // current week when there is none or the news cannot be read.
  const news = useAthleteNews(athleteId);
  const waitingForNews = !named && news.isPending;
  const first = news.data?.firstNewsWeek;
  const week = named ? asked : first != null && isValidIsoWeek(first) ? first : current;
  const openedId = params.get('treino');
  // Coming back to the tab asks again: a coach may have scheduled or commented meanwhile.
  const query = useAthleteWeek(athleteId, week, 'always', !waitingForNews);
  const agenda = useAthleteAgenda(athleteId, week);

  let body: ReactNode;
  if (query.data === undefined) {
    body = query.isError ? (
      <RetryNote message={LOAD_ERROR} onRetry={() => void query.refetch()} />
    ) : (
      <LoadingNote />
    );
  } else if (openedId !== null) {
    const opened = query.data.assignments.find((assignment) => assignment.id === openedId);
    body = opened ? (
      <TrainingView key={`${athleteId}:${opened.id}`} athleteId={athleteId} assignment={opened} />
    ) : (
      <p>Este treino não está nesta semana.</p>
    );
  } else if (agenda.isPending) {
    body = <LoadingNote />;
  } else {
    const entries = agendaEntries(week, query.data.assignments, agenda.data?.events ?? []);
    body = (
      <>
        {agenda.isError && (
          <RetryNote message={EVENTS_ERROR} onRetry={() => void agenda.refetch()} />
        )}
        {entries.length === 0 && !agenda.isError && <EmptyState icon={CalendarX} title={NOTHING} />}
        {entries.length > 0 && (
          <WeekDays
            assignments={entries}
            card={(entry) =>
              'event' in entry ? (
                <EventCard key={entry.id} athleteId={athleteId} week={week} event={entry.event} />
              ) : (
                <TrainingCard key={entry.id} week={week} assignment={entry.training} />
              )
            }
          />
        )}
      </>
    );
  }

  return (
    <div className={cn('flex flex-1 flex-col gap-4', openedId !== null && 'max-w-3xl')}>
      {openedId === null ? (
        <>
          <PageToolbar>
            <WeekNavigator
              week={week}
              current={current}
              onChange={(value) => setParams({ aba: 'agenda', week: value }, { replace: true })}
            />
          </PageToolbar>
          <EventNoticesBlock athleteId={athleteId} week={week} />
        </>
      ) : (
        <Link to={{ search: searchFor(week) }} className={linkClass}>
          Voltar à semana
        </Link>
      )}
      {body}
    </div>
  );
}
