import { client, type TravelAuthorizationVersion } from '@escolinha/api-client';
import { travelAuthorizationStatusLabels } from '@escolinha/shared';
import { ExternalLink } from 'lucide-react';
import { Badge } from '@/features/groups/ui-parts';
import { formatDateTime } from '@/lib/format-date-time';

function Version({ version }: { version: TravelAuthorizationVersion }) {
  const file = client.buildUrl({
    url: '/api/travel-authorizations/{id}/file',
    path: { id: version.id },
  });
  return (
    <li
      aria-label={`Versão ${version.version}`}
      className="flex min-w-0 flex-col gap-1 rounded-md border border-border p-3 text-sm"
    >
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">Versão {version.version}</span>
        <Badge>{travelAuthorizationStatusLabels[version.status]}</Badge>
      </p>
      <p className="[overflow-wrap:anywhere]">
        {`Enviada por ${version.uploadedBy.name} em ${formatDateTime(version.uploadedAt)}`}
      </p>
      {version.reviewedBy && version.reviewedAt && (
        <p>{`Analisada por ${version.reviewedBy.name} em ${formatDateTime(version.reviewedAt)}`}</p>
      )}
      {version.reviewNote && (
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">Recado: {version.reviewNote}</p>
      )}
      <a
        href={file}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Abrir arquivo da versão ${version.version} (abre em uma nova aba)`}
        className="inline-flex min-h-11 max-w-full items-center gap-2 self-start font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span className="break-all">{version.originalName}</span>
        <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
      </a>
    </li>
  );
}

/** Every version of a signed term, newest first, each with its file and the review note. */
export function AuthorizationVersions({
  versions,
}: {
  versions: readonly TravelAuthorizationVersion[];
}) {
  return (
    <ul aria-label="Versões" className="flex flex-col gap-2">
      {versions.map((version) => (
        <Version key={version.id} version={version} />
      ))}
    </ul>
  );
}
