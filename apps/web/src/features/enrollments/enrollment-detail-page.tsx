import {
  getApiEnrollmentsByIdOptions,
  postApiEnrollmentsByIdStartReviewMutation,
  type EnrollmentDetail,
} from '@escolinha/api-client';
import { can, formatRegistration, type Actor } from '@escolinha/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Page } from '@/components/ui/page';
import type { BackLink } from '@/components/ui/page-header';
import { toast } from '@/components/ui/sonner';
import { messageForError, readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { ReviewSection } from '@/features/enrollment-form/review-section';
import { useListBackLink } from '@/lib/list-view';
import { ApprovalPreviewDialog } from './approval-preview-dialog';
import { EnrollmentEditForm, toFormValues } from './enrollment-edit-form';
import { EnrollmentFiles } from './enrollment-files';
import { StatusBadge } from './status-badge';
import { ENROLLMENT_ERROR_CODES, GENERIC_ENROLLMENT_ERROR, formatSubmittedDate } from './labels';
import { RejectDialog } from './reject-dialog';
import { useInvalidateEnrollments } from './use-invalidate-enrollments';
import { useModalityOptions } from './use-modality-options';

const NO_ACCESS = 'Você não tem permissão para ver esta página.';
const LOAD_ERROR = 'Não foi possível carregar a inscrição.';

/** Two balanced columns where they fit, each block in one piece, read down the first one first. */
const REVIEW_COLUMNS = 'xl:block xl:columns-2 xl:gap-x-6 xl:*:mb-4 xl:*:break-inside-avoid';

interface Approved {
  athleteId: string;
  registrationNumber: number;
}

function Actions({
  enrollment,
  actor,
  onEdit,
  onApprove,
  onReject,
}: {
  enrollment: EnrollmentDetail;
  actor: Actor;
  onEdit: () => void;
  onApprove: () => void;
  onReject: () => void;
}) {
  const invalidate = useInvalidateEnrollments();
  const start = useMutation({
    ...postApiEnrollmentsByIdStartReviewMutation(),
    // Here and not on `mutate`: this runs even when the buttons were replaced by the edit form.
    onSuccess: () => void invalidate(),
    onError: (error) =>
      toast.error(messageForError(error, ENROLLMENT_ERROR_CODES, GENERIC_ENROLLMENT_ERROR)),
  });
  const open = enrollment.status === 'pending' || enrollment.status === 'in_review';
  const canUpdate = can(actor, 'enrollments.update');
  const canReview = can(actor, 'enrollments.review');
  if (!open || (!canUpdate && !canReview)) return null;

  function startReview() {
    start.mutate({ path: { id: enrollment.id } });
  }

  return (
    <>
      {canReview && enrollment.status === 'pending' && (
        <Button type="button" variant="secondary" disabled={start.isPending} onClick={startReview}>
          {start.isPending ? 'Enviando…' : 'Iniciar análise'}
        </Button>
      )}
      {canUpdate && (
        <Button type="button" variant="secondary" onClick={onEdit}>
          Editar
        </Button>
      )}
      {canReview && (
        <Button type="button" variant="secondary" onClick={onReject}>
          Recusar
        </Button>
      )}
      {canReview && (
        <Button type="button" onClick={onApprove}>
          Aprovar
        </Button>
      )}
    </>
  );
}

/** The page while the enrollment is not on screen: loading, missing or refused. */
function Frame({ back, children }: { back: BackLink; children: ReactNode }) {
  return (
    <Page title="Inscrição" back={back}>
      {children}
    </Page>
  );
}

function EnrollmentView({ id, actor, back }: { id: string; actor: Actor; back: BackLink }) {
  const [editing, setEditing] = useState(false);
  const [dialog, setDialog] = useState<'approve' | 'reject' | null>(null);
  const [approved, setApproved] = useState<Approved | null>(null);
  const enrollment = useQuery({ ...getApiEnrollmentsByIdOptions({ path: { id } }), retry: false });
  const modalities = useModalityOptions();

  if (enrollment.isPending || modalities.query.isPending) {
    return (
      <Frame back={back}>
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      </Frame>
    );
  }
  if (enrollment.isError || modalities.query.isError) {
    const apiError = readApiError(enrollment.error);
    return (
      <Frame back={back}>
        <div role="alert" className="flex flex-col items-start gap-3">
          <p>
            {apiError && ['not_found', 'forbidden'].includes(apiError.code)
              ? apiError.message
              : LOAD_ERROR}
          </p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              void enrollment.refetch();
              void modalities.query.refetch();
            }}
          >
            Tentar novamente
          </Button>
        </div>
      </Frame>
    );
  }

  const data = enrollment.data;
  const athleteName = data.formData.athlete.fullName;
  // Right after approving the answer carries the id; after a reload the enrollment keeps it.
  const athleteId = approved?.athleteId ?? data.athleteId;

  const body: ReactNode = editing ? (
    <EnrollmentEditForm
      enrollmentId={data.id}
      formData={data.formData}
      modalities={modalities.rows}
      onDone={() => setEditing(false)}
    />
  ) : (
    <>
      <h2 className="text-xl font-semibold">Dados da inscrição</h2>
      <ReviewSection
        values={toFormValues(data.formData)}
        options={{ modalities: modalities.all, documentTypes: [] }}
        className={REVIEW_COLUMNS}
      />
      <EnrollmentFiles enrollmentId={data.id} files={data.files} />
    </>
  );

  return (
    <Page
      title={`Inscrição ${data.protocol}`}
      back={back}
      description={
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={data.status} />
          {data.possibleDuplicate && (
            <span className="rounded-full border border-accent bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
              Possível duplicata
            </span>
          )}
          <p>
            {athleteName} · enviada em {formatSubmittedDate(data.submittedAt)}
          </p>
        </div>
      }
      actions={
        !editing && (
          <Actions
            enrollment={data}
            actor={actor}
            onEdit={() => setEditing(true)}
            onApprove={() => setDialog('approve')}
            onReject={() => setDialog('reject')}
          />
        )
      }
    >
      {data.status === 'rejected' && data.rejectionReason !== null && (
        <Card className="flex flex-col gap-1">
          <h2 className="text-base font-semibold">Motivo da recusa</h2>
          <p className="break-words text-sm">{data.rejectionReason}</p>
        </Card>
      )}
      {athleteId !== null && (
        <Card role="status" className="flex flex-col items-start gap-2 border-success">
          <p className="font-medium">
            Inscrição aprovada.
            {approved && ` Matrícula ${formatRegistration(approved.registrationNumber)}.`}
          </p>
          <Button asChild>
            <Link to={`/atletas/${athleteId}`}>Abrir perfil do atleta</Link>
          </Button>
        </Card>
      )}
      {body}
      {dialog === 'approve' && (
        <ApprovalPreviewDialog
          enrollmentId={data.id}
          onClose={() => setDialog(null)}
          onApproved={(result) => {
            setApproved(result);
            setDialog(null);
          }}
        />
      )}
      {dialog === 'reject' && (
        <RejectDialog
          enrollmentId={data.id}
          athleteName={athleteName}
          onClose={() => setDialog(null)}
        />
      )}
    </Page>
  );
}

export function EnrollmentDetailPage() {
  const { id } = useParams();
  const { actor, status, user } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'enrollments.read');
  const back = {
    ...useListBackLink('enrollments', '/inscricoes', user?.id ?? null),
    label: 'Voltar para inscrições',
  };

  if (status !== 'loading' && allowed && id) {
    return <EnrollmentView id={id} actor={actor} back={back} />;
  }
  return (
    <Frame back={back}>
      {status === 'loading' ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : (
        <p>{NO_ACCESS}</p>
      )}
    </Frame>
  );
}
