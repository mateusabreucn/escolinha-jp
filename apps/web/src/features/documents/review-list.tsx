import { postApiDocumentsByIdApproveMutation, type ReviewQueueItem } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { Check, RotateCcw } from 'lucide-react';
import { DataList, RowAction, RowLink, type DataColumn } from '@/components/ui/data-list';
import { toast } from '@/components/ui/sonner';
import { readApiError } from '@/features/auth/api-error';
import { formatFileSize, formatSubmittedDate } from '@/features/enrollments/labels';
import { DocumentFileLink } from './document-file-link';
import { ACTION_ERROR, REVIEW_CONFLICT_MESSAGES, documentFileUrl } from './labels';
import { useInvalidateDocuments } from './use-invalidate-documents';

const label = (document: ReviewQueueItem) =>
  `${document.athlete.fullName}: ${document.documentType.name}`;

/**
 * The file of a pending document. Images get a small preview with a plain `<img>` on the API file
 * route (the CSP allows `img-src 'self'`, so no blob URL); a PDF has no preview. The name opens
 * the file in a new tab.
 */
function FileCell({ document }: { document: ReviewQueueItem }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      {document.mimeType.startsWith('image/') && (
        <img
          src={documentFileUrl(document.id)}
          alt={`Pré-visualização de ${document.originalName}`}
          loading="lazy"
          className="size-12 shrink-0 rounded-md border border-border bg-muted object-cover"
        />
      )}
      <DocumentFileLink id={document.id} name={document.originalName} />
    </span>
  );
}

const columns: DataColumn<ReviewQueueItem>[] = [
  {
    key: 'athlete',
    label: 'Atleta',
    width: '1.3fr',
    title: (document) => document.athlete.fullName,
    render: (document) => (
      <RowLink
        to={`/atletas/${document.athlete.id}`}
        className="min-w-0 break-words font-medium underline cut-cells:truncate"
      >
        {document.athlete.fullName}
      </RowLink>
    ),
  },
  {
    key: 'type',
    label: 'Documento',
    width: '1.2fr',
    slot: 'subtitle',
    render: (document) => document.documentType.name,
  },
  {
    key: 'sent',
    label: 'Enviado',
    width: '1.3fr',
    render: (document) =>
      `${formatSubmittedDate(document.uploadedAt)} · versão ${document.version} · ${formatFileSize(document.sizeBytes)}`,
    wrap: true,
  },
  {
    key: 'file',
    label: 'Arquivo',
    width: '1.6fr',
    render: (document) => <FileCell document={document} />,
  },
];

/** Approve and "Pedir reenvio" for one pending document; the approval is a mutation per row. */
function ReviewActions({
  document,
  onAskResubmission,
}: {
  document: ReviewQueueItem;
  onAskResubmission: (document: ReviewQueueItem) => void;
}) {
  const invalidate = useInvalidateDocuments();
  const approve = useMutation({
    ...postApiDocumentsByIdApproveMutation(),
    // Here and not on `mutate`: these run even when the queue was left while approving.
    onSuccess: () => void invalidate(),
    onError: (error) => {
      if (REVIEW_CONFLICT_MESSAGES[readApiError(error)?.code ?? ''] !== undefined) {
        void invalidate();
      }
    },
  });
  const name = label(document);

  function approveDocument() {
    approve.mutate(
      { path: { id: document.id } },
      {
        onError: (error) => {
          const message = REVIEW_CONFLICT_MESSAGES[readApiError(error)?.code ?? ''];
          toast.error(message ?? ACTION_ERROR);
        },
      },
    );
  }

  return (
    <>
      <RowAction
        label={approve.isPending ? 'Aprovando…' : 'Aprovar'}
        ariaLabel={approve.isPending ? 'Aprovando…' : `Aprovar ${name}`}
        icon={Check}
        variant="primary"
        disabled={approve.isPending}
        onClick={approveDocument}
      />
      <RowAction
        label="Pedir reenvio"
        ariaLabel={`Pedir reenvio de ${name}`}
        icon={RotateCcw}
        onClick={() => onAskResubmission(document)}
      />
    </>
  );
}

/** The pending documents of the review queue: who sent what, the file, and the two decisions. */
export function ReviewList({
  documents,
  stale,
  onAskResubmission,
}: {
  documents: ReviewQueueItem[];
  stale: boolean;
  onAskResubmission: (document: ReviewQueueItem) => void;
}) {
  return (
    <DataList
      label="Documentos para análise"
      columns={columns}
      items={documents}
      getKey={(document) => document.id}
      getLabel={label}
      actions={(document) => (
        <ReviewActions document={document} onAskResubmission={onAskResubmission} />
      )}
      actionsWidth="6rem"
      stale={stale}
    />
  );
}
