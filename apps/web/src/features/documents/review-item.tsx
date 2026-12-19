import { postApiDocumentsByIdApproveMutation, type ReviewQueueItem } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { readApiError } from '@/features/auth/api-error';
import { formatFileSize, formatSubmittedDate } from '@/features/enrollments/labels';
import { DocumentFileLink } from './document-file-link';
import { ACTION_ERROR, REVIEW_CONFLICT_MESSAGES, documentFileUrl } from './labels';
import { ResubmissionDialog } from './resubmission-dialog';
import { useInvalidateDocuments } from './use-invalidate-documents';

/**
 * One pending document of the queue. Images are previewed inline with a plain `<img>` on the API
 * file route (the CSP allows `img-src 'self'`, so no blob URL); a PDF opens in a new tab.
 */
export function ReviewItem({
  document,
  onConflict,
}: {
  document: ReviewQueueItem;
  onConflict: (message: string) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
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
  const isImage = document.mimeType.startsWith('image/');

  function approveDocument() {
    setProblem(null);
    approve.mutate(
      { path: { id: document.id } },
      {
        onError: (error) => {
          const message = REVIEW_CONFLICT_MESSAGES[readApiError(error)?.code ?? ''];
          if (message === undefined) {
            setProblem(ACTION_ERROR);
            return;
          }
          onConflict(message);
        },
      },
    );
  }

  return (
    <li aria-label={`${document.athlete.fullName}: ${document.documentType.name}`}>
      <Card className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <Link
            to={`/atletas/${document.athlete.id}`}
            className="flex min-h-11 w-fit max-w-full items-center break-words font-semibold text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {document.athlete.fullName}
          </Link>
          <p className="break-words text-sm font-medium">{document.documentType.name}</p>
          <p className="text-sm text-muted-foreground">
            Enviado em {formatSubmittedDate(document.uploadedAt)} · versão {document.version} ·{' '}
            {formatFileSize(document.sizeBytes)}
          </p>
        </div>
        {isImage && (
          <img
            src={documentFileUrl(document.id)}
            alt={`Pré-visualização de ${document.originalName}`}
            loading="lazy"
            className="max-h-80 w-full rounded-md border border-border bg-muted object-contain"
          />
        )}
        <DocumentFileLink id={document.id} name={document.originalName} />
        {problem && (
          <p role="alert" className="text-sm font-medium text-danger">
            {problem}
          </p>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="button" disabled={approve.isPending} onClick={approveDocument}>
            {approve.isPending ? 'Aprovando…' : 'Aprovar'}
          </Button>
          <Button type="button" variant="secondary" onClick={() => setAsking(true)}>
            Pedir reenvio
          </Button>
        </div>
      </Card>
      {asking && (
        <ResubmissionDialog
          documentId={document.id}
          athleteName={document.athlete.fullName}
          onClose={() => setAsking(false)}
          onConflict={onConflict}
        />
      )}
    </li>
  );
}
