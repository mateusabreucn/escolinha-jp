import {
  getApiAssignmentsWeekOptions,
  getApiGroupsOptions,
  type AssignmentWeek,
} from '@escolinha/api-client';
import { can, currentIsoWeek, isValidIsoWeek } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { CalendarX } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { newCommentsLabel } from '@/components/news-badge';
import { EmptyState } from '@/components/ui/empty-state';
import { Label } from '@/components/ui/label';
import { Page } from '@/components/ui/page';
import { Select } from '@/components/ui/select';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { Badge, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { seesEveryAssignment } from './assignment-access';
import {
  WEEK_ERROR,
  WEEK_NAV_LABEL,
  answersCount,
  locationName,
  timeRange,
} from './assignment-labels';
import { NO_ACCESS } from './labels';
import { RollCallEntry } from './roll-call-entry';
import { TargetLabel } from './target-label';
import { WeekDays, WeekNavigator } from './week-view';

type WeekAssignment = AssignmentWeek['assignments'][number];

function AssignmentCard({ assignment }: { assignment: WeekAssignment }) {
  return (
    <li className="flex flex-col rounded-md border border-border">
      <Link
        to={`/atribuicoes/${assignment.id}`}
        className="flex min-h-11 flex-col gap-1 rounded-md p-3 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <span className="break-words text-base font-semibold text-link">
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
        {assignment.unreadComments > 0 && (
          <span className="self-start">
            <Badge tone="accent">{newCommentsLabel(assignment.unreadComments)}</Badge>
          </span>
        )}
      </Link>
      {/*
        The week lists only the assignments the viewer manages, and opening a roll call follows
        the same rule (M6-D3), so every card may offer it from its date on (DEV-190).
      */}
      <RollCallEntry
        assignmentId={assignment.id}
        date={assignment.date}
        progress={assignment.attendance}
        className="mx-0 max-w-none justify-start self-stretch rounded-none rounded-b-md border-t border-border focus-visible:-outline-offset-2 md:min-h-11"
      />
    </li>
  );
}

/** Management narrows the week to one group; a past week may name one since deactivated. */
function GroupFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const id = useId();
  const groups = useQuery({ ...getApiGroupsOptions({ query: { active: 'all' } }), retry: false });
  return (
    <div className="flex flex-col gap-1 md:w-64">
      <Label htmlFor={id}>Grupo</Label>
      <Select
        id={id}
        value={groups.data ? value : ''}
        disabled={!groups.data}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Todos os grupos</option>
        {groups.data?.map((group) => (
          <option key={group.id} value={group.id}>
            {group.active ? group.name : `${group.name} (desativado)`}
          </option>
        ))}
      </Select>
      {groups.isError && (
        <RetryNote
          message="Não foi possível carregar os grupos."
          onRetry={() => void groups.refetch()}
        />
      )}
    </div>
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
    return (
      <Page title={WEEK_NAV_LABEL}>
        <LoadingNote />
      </Page>
    );
  }
  if (!allowed || readApiError(query.error)?.code === 'forbidden') {
    return (
      <Page title={WEEK_NAV_LABEL}>
        <p>{NO_ACCESS}</p>
      </Page>
    );
  }

  let body: ReactNode;
  if (query.isPending) {
    body = <LoadingNote />;
  } else if (query.isError) {
    body = <RetryNote message={WEEK_ERROR} onRetry={() => void query.refetch()} />;
  } else if (query.data.assignments.length === 0) {
    body = (
      <EmptyState
        icon={CalendarX}
        title="Nenhum treino nesta semana."
        description="Abra um treino em “Treinos” e use “Atribuir” para agendar."
      />
    );
  } else {
    body = (
      <WeekDays
        assignments={query.data.assignments}
        card={(assignment) => <AssignmentCard key={assignment.id} assignment={assignment} />}
      />
    );
  }

  return (
    <Page
      title={WEEK_NAV_LABEL}
      toolbar={
        <>
          <WeekNavigator
            week={week}
            current={current}
            onChange={(value) => setParam('week', value)}
          />
          {filters && (
            <GroupFilter value={groupId} onChange={(value) => setParam('groupId', value)} />
          )}
        </>
      }
    >
      {body}
    </Page>
  );
}
