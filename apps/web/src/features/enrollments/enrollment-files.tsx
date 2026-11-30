import { client, type EnrollmentFile } from '@escolinha/api-client';
import { ExternalLink } from 'lucide-react';
import { formatFileSize } from './labels';

function fileUrl(enrollmentId: string, fileId: string): string {
  return client.buildUrl({
    url: '/api/enrollments/{id}/files/{fileId}',
    path: { id: enrollmentId, fileId },
  });
}

/**
 * The files the family sent with the form. Each opens inline in a new tab, where the browser's
 * viewer offers the download (M4-D3); the API serves only the allowed types and checks the session.
 */
export function EnrollmentFiles({
  enrollmentId,
  files,
}: {
  enrollmentId: string;
  files: readonly EnrollmentFile[];
}) {
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-border p-4">
      <h2 className="text-base font-semibold">Arquivos enviados</h2>
      {files.length === 0 ? (
        <p className="text-sm font-medium">Nenhum arquivo enviado.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {files.map((file) => (
            <li key={file.id}>
              <a
                href={fileUrl(enrollmentId, file.id)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-11 items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="break-words font-medium text-primary underline">
                    {file.originalName}
                  </span>
                  <span className="text-muted-foreground">
                    {file.documentTypeName} · {formatFileSize(file.sizeBytes)}
                  </span>
                </span>
                <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
                <span className="sr-only">(abre em uma nova aba)</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
