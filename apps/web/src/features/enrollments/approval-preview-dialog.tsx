import {
  getApiEnrollmentsByIdApprovalPreviewOptions,
  postApiEnrollmentsByIdApproveMutation,
  type ApprovalPreview,
} from '@escolinha/api-client';
import { guardianRelationshipLabels } from '@escolinha/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { messageForError } from '@/features/auth/api-error';
import {
  ENROLLMENT_ERROR_CODES,
  GENERIC_ENROLLMENT_ERROR,
  blockingTodo,
  differenceLabel,
  differenceValue,
  loginOutcomeText,
} from './labels';
import { useInvalidateAfterApproval } from './use-invalidate-enrollments';

/** Closing is refused while the approval is running: the answer must come back to this dialog. */
const ignore = () => undefined;

type PersonPlan = ApprovalPreview['athlete'] | ApprovalPreview['guardians'][number];

const PREVIEW_ERROR = 'Não foi possível carregar a prévia da aprovação.';
const PREVIEW_ERROR_CODES = ['invalid_status', 'not_found', 'forbidden'];

/** The login line of one person: calm information, never an error, except a real conflict. */
function LoginNote({
  login,
  subject,
}: {
  login: PersonPlan['login'];
  subject: 'athlete' | 'guardian';
}) {
  const conflict = login.outcome === 'email_conflict';
  const Icon = conflict ? TriangleAlert : Info;
  return (
    <p
      className={
        conflict
          ? 'flex items-start gap-2 text-sm font-medium text-danger'
          : 'flex items-start gap-2 text-sm text-muted-foreground'
      }
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{loginOutcomeText(login.outcome, login.email, subject)}</span>
    </p>
  );
}

function Differences({ person }: { person: PersonPlan }) {
  if (person.match === 'new') {
    return <p className="text-sm text-muted-foreground">Será criada a partir da inscrição.</p>;
  }
  if (person.differences.length === 0) {
    return <p className="text-sm text-muted-foreground">Os dados batem com o cadastro.</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">
        Os dados cadastrados não serão alterados. Se precisar, edite a pessoa depois. Diferenças:
      </p>
      <dl className="flex flex-col gap-2 text-sm">
        {person.differences.map((difference) => (
          <div key={difference.field} className="flex flex-col">
            <dt className="font-medium">{differenceLabel(difference.field)}</dt>
            <dd>No formulário: {differenceValue(difference.field, difference.formValue)}</dd>
            <dd>No cadastro: {differenceValue(difference.field, difference.storedValue)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function PersonCard({
  role,
  person,
  detail,
}: {
  role: 'Atleta' | 'Responsável';
  person: PersonPlan;
  detail?: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={`${role}: ${person.fullName}`}
      className="flex flex-col gap-2 rounded-lg border border-border p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 break-words font-semibold">{person.fullName}</p>
        <span className="shrink-0 rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium">
          {person.match === 'existing' ? 'Pessoa já cadastrada' : 'Nova pessoa'}
        </span>
      </div>
      {detail}
      <Differences person={person} />
      <LoginNote login={person.login} subject={role === 'Atleta' ? 'athlete' : 'guardian'} />
    </div>
  );
}

function PreviewBody({ preview }: { preview: ApprovalPreview }) {
  return (
    <div className="flex flex-col gap-4">
      {preview.blockingProblems.length > 0 && (
        <section className="flex flex-col gap-2 rounded-lg border border-danger p-3">
          <h3 className="flex items-center gap-2 text-base font-semibold text-danger">
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
            Antes de aprovar
          </h3>
          <ul className="flex flex-col gap-3">
            {preview.blockingProblems.map((problem) => (
              <li
                key={`${problem.code}-${problem.subject}-${problem.guardianIndex ?? 'athlete'}`}
                className="flex flex-col gap-1 text-sm"
              >
                <p className="font-medium">{problem.message}</p>
                <p>{blockingTodo[problem.code]}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      <PersonCard
        role="Atleta"
        person={preview.athlete}
        detail={
          preview.athlete.minor ? (
            <p className="text-sm text-muted-foreground">Menor de 18 anos.</p>
          ) : undefined
        }
      />
      {preview.guardians.map((guardian, index) => (
        <PersonCard
          key={`${guardian.fullName}-${index}`}
          role="Responsável"
          person={guardian}
          detail={
            <p className="text-sm text-muted-foreground">
              {guardianRelationshipLabels[guardian.relationship]}
              {guardian.isPrimary && (
                <>
                  {' · '}
                  <span className="font-medium text-foreground">Responsável principal</span>
                </>
              )}
            </p>
          }
        />
      ))}
      <section className="flex flex-col gap-1">
        <h3 className="text-base font-semibold">Modalidades</h3>
        {preview.modalities.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma modalidade escolhida.</p>
        ) : (
          <ul className="list-disc pl-5 text-sm">
            {preview.modalities.map((modality) => (
              <li key={modality.id}>{modality.name}</li>
            ))}
          </ul>
        )}
      </section>
      <section className="flex flex-col gap-1">
        <h3 className="text-base font-semibold">Documentos para a pasta do atleta</h3>
        {preview.documents.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum documento enviado.</p>
        ) : (
          <ul className="list-disc pl-5 text-sm">
            {preview.documents.map((document) => (
              <li key={document.fileId}>{document.documentTypeName}</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/**
 * What approving would do, per person: matched or new, the field differences, and the login
 * outcome. Confirming is disabled while any blocking problem exists; the API checks again.
 */
export function ApprovalPreviewDialog({
  enrollmentId,
  onApproved,
  onClose,
}: {
  enrollmentId: string;
  onApproved: (result: { athleteId: string; registrationNumber: number }) => void;
  onClose: () => void;
}) {
  // Never reused: each opening asks again, so the preview is what approving would do right now.
  const preview = useQuery({
    ...getApiEnrollmentsByIdApprovalPreviewOptions({ path: { id: enrollmentId } }),
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });
  const invalidate = useInvalidateAfterApproval();
  // `onSuccess` is in the options, not in `mutate()`, so it still runs if the dialog unmounts.
  const approve = useMutation({
    ...postApiEnrollmentsByIdApproveMutation(),
    onSuccess: ({ athleteId, registrationNumber }) => {
      void invalidate();
      onApproved({ athleteId, registrationNumber });
    },
  });
  const blocked = (preview.data?.blockingProblems.length ?? 0) > 0;

  function confirm() {
    approve.mutate({ path: { id: enrollmentId } });
  }

  let body: ReactNode;
  if (preview.isPending) {
    body = (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    );
  } else if (preview.isError) {
    body = (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className="text-sm font-medium text-danger">
          {messageForError(preview.error, PREVIEW_ERROR_CODES, PREVIEW_ERROR)}
        </p>
        <Button type="button" variant="secondary" onClick={() => void preview.refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  } else {
    body = <PreviewBody preview={preview.data} />;
  }

  return (
    <Dialog title="Aprovar inscrição" onClose={approve.isPending ? ignore : onClose}>
      <div className="flex flex-col gap-4">
        {body}
        {approve.isError && (
          <p role="alert" className="text-sm font-medium text-danger">
            {messageForError(approve.error, ENROLLMENT_ERROR_CODES, GENERIC_ENROLLMENT_ERROR)}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" disabled={approve.isPending} onClick={onClose}>
            Cancelar
          </Button>
          {preview.data && (
            <Button type="button" disabled={blocked || approve.isPending} onClick={confirm}>
              {approve.isPending ? 'Aprovando…' : 'Confirmar aprovação'}
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
