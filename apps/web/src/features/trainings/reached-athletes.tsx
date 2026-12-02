import {
  deleteApiAssignmentsByIdExclusionsByAthleteIdMutation,
  postApiAssignmentsByIdCustomizeMutation,
  postApiAssignmentsByIdExclusionsMutation,
  type AssignmentDetail,
} from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Badge, DialogActions, FormError } from '@/features/groups/ui-parts';
import {
  CUSTOMIZED_LABEL,
  CUSTOMIZED_REASON,
  answersCount,
  assignmentErrorMessage,
  reachedStatusLabels,
} from './assignment-labels';
import { TEXTAREA_CLASS } from './form-parts';
import { useInvalidateAssignments } from './use-invalidate-assignments';

type Reached = AssignmentDetail['reached'][number];
type Exclusion = AssignmentDetail['exclusions'][number];

/** The API stores up to 200 characters of reason. */
const REASON_MAX = 200;

/**
 * Takes one athlete off a group's training. The reason is free text that may hold health details:
 * only the "Excluídos" list shows it; never repeat it in a message or log it.
 */
function ExcludeDialog({
  assignmentId,
  athlete,
  onClose,
}: {
  assignmentId: string;
  athlete: Reached;
  onClose: () => void;
}) {
  const id = useId();
  const invalidate = useInvalidateAssignments();
  const exclude = useMutation({
    ...postApiAssignmentsByIdExclusionsMutation(),
    // Runs even when the dialog was closed while sending.
    onSettled: () => void invalidate(),
  });
  const [reason, setReason] = useState('');

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    exclude.reset();
    const text = reason.trim();
    exclude.mutate(
      {
        path: { id: assignmentId },
        body: { athleteId: athlete.athleteId, ...(text !== '' && { reason: text }) },
      },
      { onSuccess: () => onClose() },
    );
  }

  return (
    <Dialog title={`Excluir ${athlete.fullName} deste treino?`} onClose={onClose}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <p className="text-sm">
          Só este agendamento deixa de chegar ao atleta. Você pode restaurar depois.
        </p>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-reason`} className="text-sm font-medium">
            Motivo (opcional)
          </label>
          <textarea
            id={`${id}-reason`}
            rows={2}
            maxLength={REASON_MAX}
            autoComplete="off"
            className={TEXTAREA_CLASS}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
        {exclude.isError && <FormError>{assignmentErrorMessage(exclude.error)}</FormError>}
        <DialogActions
          submitLabel="Excluir do treino"
          pendingLabel="Excluindo…"
          pending={exclude.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}

/** Copies the training for one athlete and takes them off the group's (M5-D10). */
function CustomizeDialog({
  assignmentId,
  athlete,
  onClose,
}: {
  assignmentId: string;
  athlete: Reached;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const invalidate = useInvalidateAssignments();
  const customize = useMutation({
    ...postApiAssignmentsByIdCustomizeMutation(),
    // Opens the copy, ready to be changed.
    onSuccess: async (result) => {
      await navigate(`/treinos/${result.trainingId}`);
      void invalidate();
    },
    onError: () => void invalidate(),
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    customize.mutate({ path: { id: assignmentId }, body: { athleteId: athlete.athleteId } });
  }

  return (
    <Dialog title={`Personalizar o treino para ${athlete.fullName}?`} onClose={onClose}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <p className="text-sm">
          Criamos uma cópia do treino só para este atleta, na mesma data, horário e local. Ele deixa
          de receber o treino da turma.
        </p>
        {customize.isError && <FormError>{assignmentErrorMessage(customize.error)}</FormError>}
        <DialogActions
          submitLabel="Personalizar"
          pendingLabel="Personalizando…"
          pending={customize.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}

function AthleteRow({
  athlete,
  onExclude,
  onCustomize,
}: {
  athlete: Reached;
  onExclude: (() => void) | null;
  onCustomize: (() => void) | null;
}) {
  const nameId = useId();
  const status = reachedStatusLabels[athlete.status];
  return (
    <li
      aria-labelledby={nameId}
      className="flex flex-col gap-2 rounded-lg border border-border p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span id={nameId} className="min-w-0 break-words font-semibold">
          {athlete.fullName}
        </span>
        {status && <Badge>{status}</Badge>}
        <Badge tone={athlete.answered ? 'accent' : 'neutral'}>
          {athlete.answered ? 'Respondeu' : 'Sem resposta'}
        </Badge>
      </div>
      {(onExclude || onCustomize) && (
        <div className="flex flex-col gap-2 sm:flex-row">
          {onCustomize && (
            <Button type="button" variant="outline" aria-describedby={nameId} onClick={onCustomize}>
              Personalizar para este atleta
            </Button>
          )}
          {onExclude && (
            <Button type="button" variant="outline" aria-describedby={nameId} onClick={onExclude}>
              Excluir do treino
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Who is off this date, and why: the reason is for whoever manages the training, which is the
 * only audience the API answers on this screen (M5-D8).
 */
function ExcludedList({
  assignmentId,
  exclusions,
  canRestore,
}: {
  assignmentId: string;
  exclusions: Exclusion[];
  canRestore: boolean;
}) {
  const headingId = useId();
  const invalidate = useInvalidateAssignments();
  const restore = useMutation({
    ...deleteApiAssignmentsByIdExclusionsByAthleteIdMutation(),
    onSettled: () => void invalidate(),
  });

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-lg font-semibold">
        Excluídos
      </h2>
      {restore.isError && <FormError>{assignmentErrorMessage(restore.error)}</FormError>}
      {exclusions.length === 0 ? (
        <p className="text-sm text-muted-foreground">Ninguém foi excluído.</p>
      ) : (
        <ul aria-labelledby={headingId} className="flex flex-col gap-2">
          {exclusions.map((exclusion) => (
            <li
              key={exclusion.athleteId}
              aria-label={exclusion.fullName}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
            >
              <span className="flex min-w-0 flex-col">
                <span className="break-words font-semibold">{exclusion.fullName}</span>
                {exclusion.reason && (
                  // Free text, possibly one long word: it must wrap inside the card.
                  <span className="whitespace-pre-line wrap-anywhere text-sm text-muted-foreground">
                    {exclusion.reason === CUSTOMIZED_REASON
                      ? CUSTOMIZED_LABEL
                      : `Motivo: ${exclusion.reason}`}
                  </span>
                )}
              </span>
              {canRestore && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={restore.isPending}
                  onClick={() =>
                    restore.mutate({
                      path: { id: assignmentId, athleteId: exclusion.athleteId },
                    })
                  }
                >
                  Restaurar
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Who the training reaches and who answered; on a group's training, the exclusions and the
 * copy for one athlete. An athlete who answered keeps the training (409 otherwise).
 */
export function ReachedAthletes({
  assignment,
  canExclude,
  canCustomize,
}: {
  assignment: AssignmentDetail;
  canExclude: boolean;
  canCustomize: boolean;
}) {
  const headingId = useId();
  const [open, setOpen] = useState<{ action: 'exclude' | 'customize'; athlete: Reached } | null>(
    null,
  );
  const ofGroup = assignment.target.kind === 'group';
  const { reached } = assignment;
  const answered = reached.filter((athlete) => athlete.answered).length;

  return (
    <>
      <section aria-labelledby={headingId} className="flex flex-col gap-2">
        <h2 id={headingId} className="text-lg font-semibold">
          Atletas do treino
        </h2>
        {reached.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum atleta recebe este treino.</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {answersCount(answered, reached.length)}
            </p>
            <ul aria-labelledby={headingId} className="flex flex-col gap-2">
              {reached.map((athlete) => {
                const offered = ofGroup && !athlete.answered;
                return (
                  <AthleteRow
                    key={athlete.athleteId}
                    athlete={athlete}
                    onExclude={
                      offered && canExclude ? () => setOpen({ action: 'exclude', athlete }) : null
                    }
                    onCustomize={
                      offered && canCustomize
                        ? () => setOpen({ action: 'customize', athlete })
                        : null
                    }
                  />
                );
              })}
            </ul>
          </>
        )}
      </section>
      {ofGroup && (
        <ExcludedList
          assignmentId={assignment.id}
          exclusions={assignment.exclusions}
          canRestore={canExclude}
        />
      )}
      {open?.action === 'exclude' && (
        <ExcludeDialog
          assignmentId={assignment.id}
          athlete={open.athlete}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.action === 'customize' && (
        <CustomizeDialog
          assignmentId={assignment.id}
          athlete={open.athlete}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}
