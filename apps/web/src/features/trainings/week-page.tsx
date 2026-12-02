import {
  getApiAssignmentsWeekOptions,
  getApiGroupsOptions,
  type AssignmentWeek,
} from '@escolinha/api-client';
import { can, currentIsoWeek, isValidIsoWeek, isoWeekRange } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { formatDay } from '@/lib/format-day';
import { seesEveryAssignment } from './assignment-access';
import {
  WEEK_ERROR,
  WEEK_NAV_LABEL,
  answersCount,
  dayHeading,
  locationName,
  shiftWeek,
  timeRange,
} from './assignment-labels';
import { NO_ACCESS } from './labels';
import { TargetLabel } from './target-label';

type WeekAssignment = AssignmentWeek['assignments'][number];

function AssignmentCard({ assignment }: { assignment: WeekAssignment }) {
  return (
    <li>
      <Link
        to={`/atribuicoes/${assignment.id}`}
        className="flex min-h-11 flex-col gap-1 rounded-lg border border-border p-3 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span className="break-words text-base font-semibold text-primary">
          {assignment.training.title}
        </span>
        <TargetLabel target={assignment.target} />
        <span className="flex flex-wrap gap-x-3 text-muted-foreground">
          <span>{timeRange(assignment)}</span>
          <span className="min-w-0 break-words">{locationName(assignment)}</span>
        </span>
        <span className="font-medium">
          {answersCount(assignment.answeredCount, assignment.reachedCount)}
        </span>
      </Link>
    </li>
  );
}

function Day({ day, assignments }: { day: string; assignments: WeekAssignment[] }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-lg font-semibold">
        {dayHeading(day)}
      </h2>
      <ul className="flex flex-col gap-2">
        {assignments.map((assignment) => (
          <AssignmentCard key={assignment.id} assignment={assignment} />
        ))}
      </ul>
    </section>
  );
}

/** The days that have something, Monday first, each in the order of its start times. */
function byDay(assignments: WeekAssignment[]): [string, WeekAssignment[]][] {
  const sorted = [...assignments].sort(
    (a, b) =>
      a.date.localeCompare(b.date) || (a.startTime ?? '99').localeCompare(b.startTime ?? '99'),
  );
  const days = new Map<string, WeekAssignment[]>();
  for (const assignment of sorted) {
    days.set(assignment.date, [...(days.get(assignment.date) ?? []), assignment]);
  }
  return [...days];
}

/** Management narrows the week to one group; a past week may name one since deactivated. */
function GroupFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const id = useId();
  const groups = useQuery({ ...getApiGroupsOptions({ query: { active: 'all' } }), retry: false });
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>Turma</Label>
      <Select
        id={id}
        value={groups.data ? value : ''}
        disabled={!groups.data}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Todas as turmas</option>
        {groups.data?.map((group) => (
          <option key={group.id} value={group.id}>
            {group.active ? group.name : `${group.name} (desativada)`}
          </option>
        ))}
      </Select>
      {groups.isError && (
        <RetryNote
          message="Não foi possível carregar as turmas."
          onRetry={() => void groups.refetch()}
        />
      )}
    </div>
  );
}

function WeekNavigator({
  week,
  current,
  onChange,
}: {
  week: string;
  current: string;
  onChange: (week: string) => void;
}) {
  const { start, end } = isoWeekRange(week);
  return (
    <nav aria-label="Semana" className="flex flex-col gap-2">
      <p aria-live="polite" className="text-center text-sm font-medium">
        {formatDay(start)} a {formatDay(end)}
      </p>
      <div className="grid grid-cols-[auto_1fr_auto] gap-2">
        <Button
          type="button"
          variant="outline"
          aria-label="Semana anterior"
          onClick={() => onChange(shiftWeek(week, -1))}
        >
          <ChevronLeft aria-hidden className="size-5" />
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={week === current}
          onClick={() => onChange(current)}
        >
          Esta semana
        </Button>
        <Button
          type="button"
          variant="outline"
          aria-label="Próxima semana"
          onClick={() => onChange(shiftWeek(week, 1))}
        >
          <ChevronRight aria-hidden className="size-5" />
        </Button>
      </div>
    </nav>
  );
}

/**
 * `/semana`: the Monday-to-Sunday week (M5-D20) of the assignments the actor manages; management
 * sees every one and may filter by group. Week and filter live in the address.
 */
export function WeekPage() {
  const { actor, status } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'assignments.readWeek');
  const filters = allowed && seesEveryAssignment(actor);
  const [params, setParams] = useSearchParams();
  const current = currentIsoWeek(new Date());
  const asked = params.get('week');
  const week = asked !== null && isValidIsoWeek(asked) ? asked : current;
  const groupId = filters ? (params.get('groupId') ?? '') : '';

  const query = useQuery({
    ...getApiAssignmentsWeekOptions({ query: { week, ...(groupId !== '' && { groupId }) } }),
    enabled: allowed,
    retry: false,
  });

  function setParam(name: 'week' | 'groupId', value: string) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value === '') next.delete(name);
        else next.set(name, value);
        return next;
      },
      { replace: true },
    );
  }

  if (status === 'loading') {
    return <LoadingNote />;
  }
  if (!allowed || readApiError(query.error)?.code === 'forbidden') {
    return <p>{NO_ACCESS}</p>;
  }

  let body: ReactNode;
  if (query.isPending) {
    body = <LoadingNote />;
  } else if (query.isError) {
    body = <RetryNote message={WEEK_ERROR} onRetry={() => void query.refetch()} />;
  } else if (query.data.assignments.length === 0) {
    body = (
      <div className="flex flex-col items-start gap-2">
        <p>Nenhum treino nesta semana.</p>
        <Button asChild variant="outline">
          <Link to="/treinos">Atribuir um treino</Link>
        </Button>
      </div>
    );
  } else {
    body = byDay(query.data.assignments).map(([day, assignments]) => (
      <Day key={day} day={day} assignments={assignments} />
    ));
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">{WEEK_NAV_LABEL}</h1>
      <WeekNavigator week={week} current={current} onChange={(value) => setParam('week', value)} />
      {filters && <GroupFilter value={groupId} onChange={(value) => setParam('groupId', value)} />}
      {body}
    </div>
  );
}
