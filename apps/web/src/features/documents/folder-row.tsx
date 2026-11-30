import {
  postApiAthletesByIdDocumentsMutation,
  type DocumentFolderEntry,
  type DocumentVersion,
} from '@escolinha/api-client';
import { documentFolderStatusLabels } from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useId, useState, type ChangeEvent } from 'react';
import { messageForError } from '@/features/auth/api-error';
import { formatFileSize, formatSubmittedDate } from '@/features/enrollments/labels';
import { formatDay } from '@/lib/format-day';
import { DocumentFileLink } from './document-file-link';
import { FolderStatusBadge } from './folder-status-badge';
import {
  ACCEPTED_TYPES,
  MAX_DOCUMENT_BYTES,
  TOO_LARGE,
  UPLOAD_ERROR,
  UPLOAD_ERROR_CODES,
  requirementLabels,
} from './labels';
import { useInvalidateDocuments } from './use-invalidate-documents';

function VersionLine({ version }: { version: DocumentVersion }) {
  return (
    <div className="flex flex-col gap-1">
      <DocumentFileLink id={version.id} name={version.originalName} />
      <p className="text-sm text-muted-foreground">
        Versão {version.version} · {formatSubmittedDate(version.uploadedAt)} ·{' '}
        {formatFileSize(version.sizeBytes)} · {documentFolderStatusLabels[version.status]}
      </p>
    </div>
  );
}

/**
 * One document type of the folder: requirement, status, the current version (with the reviewer's
 * note when a resubmission was asked), older versions, and the upload of the next version.
 * `hintId` is the paragraph that states the accepted types and the size limit.
 */
export function FolderRow({
  athleteId,
  entry,
  hintId,
  canUpload,
}: {
  athleteId: string;
  entry: DocumentFolderEntry;
  hintId: string;
  canUpload: boolean;
}) {
  const inputId = useId();
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const invalidate = useInvalidateDocuments();
  const upload = useMutation(postApiAthletesByIdDocumentsMutation());
  const { documentType, current, previousVersions, status } = entry;

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Cleared so choosing the same file again (after a refusal) still fires `change`.
    input.value = '';
    setProblem(null);
    setNotice(null);
    if (!file) return;
    if (file.size > MAX_DOCUMENT_BYTES) {
      setProblem(TOO_LARGE);
      return;
    }
    upload.mutate(
      { path: { id: athleteId }, body: { documentTypeId: documentType.id, file } },
      {
        onSuccess: () => {
          setNotice('Documento enviado. Ele aguarda a análise da fundação.');
          void invalidate();
        },
        onError: (error) => setProblem(messageForError(error, UPLOAD_ERROR_CODES, UPLOAD_ERROR)),
      },
    );
  }

  return (
    <li
      aria-label={documentType.name}
      className="flex flex-col gap-3 rounded-lg border border-border p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="break-words text-base font-semibold">{documentType.name}</h3>
          <p className="text-sm text-muted-foreground">
            {requirementLabels[documentType.requirement]}
          </p>
        </div>
        <FolderStatusBadge status={status} />
      </div>

      {current && (
        <div className="flex flex-col gap-1">
          <VersionLine version={current} />
          {status === 'approved' && current.expiresAt !== null && (
            <p className="text-sm text-muted-foreground">
              Válido até {formatDay(current.expiresAt)}
            </p>
          )}
          {status === 'expired' && current.expiresAt !== null && (
            <p className="text-sm font-medium text-danger">
              Venceu em {formatDay(current.expiresAt)}. Envie um novo documento.
            </p>
          )}
          {current.status === 'resubmit_requested' && current.reviewNote !== null && (
            <p className="rounded-md border border-accent bg-accent/30 p-3 text-sm">
              <span className="font-medium">Motivo do reenvio: </span>
              {current.reviewNote}
            </p>
          )}
        </div>
      )}

      {previousVersions.length > 0 && (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            Versões anteriores ({previousVersions.length})
          </summary>
          <ul className="flex flex-col gap-3 pt-2">
            {previousVersions.map((version) => (
              <li key={version.id}>
                <VersionLine version={version} />
              </li>
            ))}
          </ul>
        </details>
      )}

      {canUpload && (
        <div className="flex flex-col items-start gap-2">
          <label
            htmlFor={inputId}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-border bg-background px-4 text-sm font-medium hover:bg-muted focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50"
          >
            <input
              id={inputId}
              type="file"
              accept={ACCEPTED_TYPES}
              className="sr-only"
              aria-describedby={hintId}
              disabled={upload.isPending}
              onChange={choose}
            />
            {upload.isPending
              ? 'Enviando…'
              : current === null
                ? `Enviar arquivo de ${documentType.name}`
                : `Enviar nova versão de ${documentType.name}`}
          </label>
          {problem && (
            <p role="alert" className="text-sm font-medium text-danger">
              {problem}
            </p>
          )}
          {notice && (
            <p role="status" className="text-sm font-medium">
              {notice}
            </p>
          )}
        </div>
      )}
    </li>
  );
}
