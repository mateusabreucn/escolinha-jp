import { currentIsoWeek, isValidIsoWeek } from '@escolinha/shared';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { NewsBadge, newCommentsLabel, newsLabel } from '@/components/news-badge';
import { Badge, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { locationName, timeRange } from '@/features/trainings/assignment-labels';
import { WeekDays, WeekNavigator } from '@/features/trainings/week-view';
import { groupName } from './training-labels';
import { TrainingView, type WeekTraining } from './training-view';
import { newsCount, useAthleteWeek } from './use-athlete-week';

const LOAD_ERROR = 'Não foi possível carregar os treinos.';

const linkClass =
  'flex min-h-11 items-center self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

const searchFor = (week: string, assignmentId?: string) =>
  `?aba=treinos&week=${week}${assignmentId ? `&treino=${assignmentId}` : ''}`;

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

/** The count on the "Treinos" tab: this week's news, whatever week is on screen. */
export function TrainingsNews({ athleteId }: { athleteId: string }) {
  const week = useAthleteWeek(athleteId, currentIsoWeek(new Date()));
  const count = newsCount(week.data);
  return <NewsBadge count={count} label={newsLabel(count)} className="ml-1" />;
}

/**
 * "Minha área" → "Treinos" (M5 spec §4.2): the athlete's week, and one training of it when the
 * address names one (`?aba=treinos&week=…&treino=…`).
 */
export function TrainingsTab({ athleteId }: { athleteId: string }) {
  const [params, setParams] = useSearchParams();
  const current = currentIsoWeek(new Date());
  const asked = params.get('week');
  const week = asked !== null && isValidIsoWeek(asked) ? asked : current;
  const openedId = params.get('treino');
  // Coming back to the tab asks again: a coach may have scheduled or commented meanwhile.
  const query = useAthleteWeek(athleteId, week, 'always');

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
  } else if (query.data.assignments.length === 0) {
    body = <p>Nenhum treino nesta semana.</p>;
  } else {
    body = (
      <WeekDays
        assignments={query.data.assignments}
        card={(assignment) => (
          <TrainingCard key={assignment.id} week={week} assignment={assignment} />
        )}
      />
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      {openedId === null ? (
        <WeekNavigator
          week={week}
          current={current}
          onChange={(value) => setParams({ aba: 'treinos', week: value }, { replace: true })}
        />
      ) : (
        <Link to={{ search: searchFor(week) }} className={linkClass}>
          Voltar à semana
        </Link>
      )}
      {body}
    </div>
  );
}
