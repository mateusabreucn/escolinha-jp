import {
  getApiEnrollmentsByIdOptions,
  postApiEnrollmentsByIdStartReviewMutation,
  type EnrollmentDetail,
} from '@escolinha/api-client';
import { can, formatRegistration, type Actor } from '@escolinha/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        {canReview && (
          <Button type="button" onClick={onApprove}>
            Aprovar
          </Button>
        )}
        {canReview && enrollment.status === 'pending' && (
          <Button
            type="button"
            variant="secondary"
            disabled={start.isPending}
            onClick={startReview}
          >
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
      </div>
    </div>
  );
}

function EnrollmentView({ id, actor }: { id: string; actor: Actor }) {
  const [editing, setEditing] = useState(false);
  const [dialog, setDialog] = useState<'approve' | 'reject' | null>(null);
  const [approved, setApproved] = useState<Approved | null>(null);
  const enrollment = useQuery({ ...getApiEnrollmentsByIdOptions({ path: { id } }), retry: false });
  const modalities = useModalityOptions();

  if (enrollment.isPending || modalities.query.isPending) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    );
  }
  if (enrollment.isError || modalities.query.isError) {
    const apiError = readApiError(enrollment.error);
    return (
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
      <Actions
        enrollment={data}
        actor={actor}
        onEdit={() => setEditing(true)}
        onApprove={() => setDialog('approve')}
        onReject={() => setDialog('reject')}
      />
      <h2 className="text-xl font-semibold">Dados da inscrição</h2>
      <ReviewSection
        values={toFormValues(data.formData)}
        options={{ modalities: modalities.all, documentTypes: [] }}
      />
      <EnrollmentFiles enrollmentId={data.id} files={data.files} />
    </>
  );

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={data.status} />
        {data.possibleDuplicate && (
          <span className="rounded-full border border-accent bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
            Possível duplicata
          </span>
        )}
        <p className="text-sm text-muted-foreground">
          {athleteName} · enviada em {formatSubmittedDate(data.submittedAt)}
        </p>
      </div>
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
    </>
  );
}

export function EnrollmentDetailPage() {
  const { id } = useParams();
  const { actor, status, user } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'enrollments.read');
  const back = useListBackLink('enrollments', '/inscricoes', user?.id ?? null);

  let content: ReactNode;
  if (status === 'loading') {
    content = (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    );
  } else if (allowed && id) {
    content = <EnrollmentView id={id} actor={actor} />;
  } else {
    content = <p>{NO_ACCESS}</p>;
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <Link
        {...back}
        className="flex min-h-11 w-fit items-center gap-2 text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Voltar para inscrições
      </Link>
      <DetailTitle id={id} allowed={allowed} />
      {content}
    </div>
  );
}

/** The h1 is the protocol once it is known, so the page names what it shows. */
function DetailTitle({ id, allowed }: { id: string | undefined; allowed: boolean }) {
  const enrollment = useQuery({
    ...getApiEnrollmentsByIdOptions({ path: { id: id ?? '' } }),
    enabled: allowed && id !== undefined,
    retry: false,
  });
  return (
    <h1 className="text-2xl font-semibold">
      {enrollment.data ? `Inscrição ${enrollment.data.protocol}` : 'Inscrição'}
    </h1>
  );
}
