import { getApiAssignmentsByIdOptions, type AssignmentDetail } from '@escolinha/api-client';
import { can, trainingModeLabels, type Actor } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { CalendarPlus, Pencil, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Page, PageColumns } from '@/components/ui/page';
import type { BackLink } from '@/components/ui/page-header';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { AssignDialog } from './assign-dialog';
import { AssignmentAnswers } from './assignment-answers';
import { assignmentRefOf } from './assignment-access';
import { DeleteAssignmentDialog, EditAssignmentDialog } from './assignment-dialogs';
import {
  ANSWERED_LOCK,
  SCHEDULED_ERROR,
  SCHEDULED_NOT_FOUND,
  locationName,
  longDay,
  timeRange,
  weekOfDay,
} from './assignment-labels';
import { NO_ACCESS } from './labels';
import { ReachedAthletes } from './reached-athletes';
import { RollCallSection } from './roll-call-section';
import { TargetLabel } from './target-label';

const BACK_TO_WEEK: BackLink = { to: '/semana', label: 'Voltar à semana' };

const linkClass =
  'flex min-h-11 items-center self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="min-w-0 break-words font-medium">{children}</dd>
    </div>
  );
}

function Screen({ assignment, actor }: { assignment: AssignmentDetail; actor: Actor }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState<'again' | 'edit' | 'delete' | null>(null);
  const ref = assignmentRefOf(assignment);
  const close = () => setOpen(null);
  const { target, hasFeedback } = assignment;
  // A deactivated group gets no new trainings (M5-D16).
  const canAssignAgain =
    can(actor, 'assignments.create', ref.target) &&
    !(target.kind === 'group' && !target.group.active);
  // From the API: a coach of the athlete manages their individual training, and the panel has no
  // coached list to work that out (DEV-184).
  const { canUpdate: mayEdit, canDelete: mayDelete } = assignment;

  return (
    <Page
      title={assignment.training.title}
      description="Treino agendado"
      back={{ to: `/semana?week=${weekOfDay(assignment.date)}`, label: BACK_TO_WEEK.label }}
      actions={
        <>
          {mayEdit && !hasFeedback && (
            <Button type="button" variant="secondary" onClick={() => setOpen('edit')}>
              <Pencil aria-hidden className="size-4" />
              Editar
            </Button>
          )}
          {canAssignAgain && (
            <Button type="button" onClick={() => setOpen('again')}>
              <CalendarPlus aria-hidden className="size-4" />
              Atribuir de novo
            </Button>
          )}
        </>
      }
    >
      <dl className="grid grid-cols-1 gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
        <Fact term="Para">
          <TargetLabel target={assignment.target} />
        </Fact>
        <Fact term="Data">{longDay(assignment.date)}</Fact>
        <Fact term="Horário">{timeRange(assignment)}</Fact>
        <Fact term="Local">{locationName(assignment)}</Fact>
        <Fact term="Tipo de treino">{trainingModeLabels[assignment.training.mode]}</Fact>
      </dl>
      <Link to={`/treinos/${assignment.training.id}`} className={linkClass}>
        Ver o treino
      </Link>

      {hasFeedback && (mayEdit || mayDelete) && (
        <p className="text-sm text-muted-foreground">{ANSWERED_LOCK}</p>
      )}

      <PageColumns>
        <div className="flex min-w-0 flex-col gap-6">
          {mayEdit && <RollCallSection assignment={assignment} />}
          <AssignmentAnswers assignment={assignment} />
        </div>
        <ReachedAthletes
          assignment={assignment}
          canExclude={can(actor, 'assignments.exclude', ref)}
          canCustomize={can(actor, 'assignments.customize', ref)}
        />
      </PageColumns>

      {mayDelete && !hasFeedback && (
        <Button
          type="button"
          variant="secondary"
          className="self-start text-danger"
          onClick={() => setOpen('delete')}
        >
          <Trash2 aria-hidden className="size-4" />
          Excluir treino agendado
        </Button>
      )}

      {open === 'again' && (
        <AssignDialog
          actor={actor}
          trainingId={assignment.training.id}
          trainingTitle={assignment.training.title}
          again={assignment}
          onClose={close}
          onCreated={(created) => void navigate(`/atribuicoes/${created.id}`)}
        />
      )}
      {open === 'edit' && <EditAssignmentDialog assignment={assignment} onClose={close} />}
      {open === 'delete' && <DeleteAssignmentDialog assignment={assignment} onClose={close} />}
    </Page>
  );
}

/** `validation_failed` on this read is the id in the address: it takes nothing else. */
const isMissing = (code: string | undefined) =>
  code === 'assignment_not_found' || code === 'validation_failed';

/**
 * `/atribuicoes/:id`: one scheduled training for its managers (M5-D8). The API answers 404 to
 * anyone else, so "not found" is also what a coach sees for a group they do not coach.
 */
export function AssignmentPage() {
  const { id = '' } = useParams();
  const { actor, status } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'assignments.readWeek');
  const query = useQuery({
    ...getApiAssignmentsByIdOptions({ path: { id } }),
    enabled: allowed,
    retry: false,
  });

  let body: ReactNode = null;
  if (status === 'loading' || (allowed && query.isPending)) {
    body = <LoadingNote />;
  } else if (!allowed || readApiError(query.error)?.code === 'forbidden') {
    body = <p>{NO_ACCESS}</p>;
  } else if (isMissing(readApiError(query.error)?.code)) {
    body = <p>{SCHEDULED_NOT_FOUND}</p>;
  } else if (query.isError) {
    body = <RetryNote message={SCHEDULED_ERROR} onRetry={() => void query.refetch()} />;
  } else if (actor !== null && query.data !== undefined) {
    return <Screen key={query.data.id} assignment={query.data} actor={actor} />;
  }

  return (
    <Page title="Treino agendado" back={BACK_TO_WEEK}>
      {body}
    </Page>
  );
}
