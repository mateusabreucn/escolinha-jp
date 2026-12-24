import type { AttendanceJustification } from '@escolinha/api-client';
import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatDateTime } from '@/lib/format-date-time';
import { justificationFileUrl } from './justification-labels';

/** Opens the attachment through the API in a new tab; nothing when there is none. */
function AttachmentLink({ justification }: { justification: AttendanceJustification }) {
  const { id, file } = justification;
  if (file === null) return null;
  return (
    <Button asChild variant="link" size="flush" className="z-10 self-start">
      <a
        href={justificationFileUrl(id)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Abrir ${file.originalName} (abre em uma nova aba)`}
      >
        <span className="break-all">{file.originalName}</span>
        <ExternalLink aria-hidden="true" />
      </a>
    </Button>
  );
}

/** The reason, who sent it and the attachment: what the athlete's list and the queue both show. */
export function JustificationBody({ justification }: { justification: AttendanceJustification }) {
  return (
    <>
      <p className="whitespace-pre-line wrap-anywhere">{justification.reason}</p>
      <p className="wrap-anywhere text-sm text-muted-foreground">
        Enviada por {justification.submittedBy.fullName} em{' '}
        {formatDateTime(justification.submittedAt)}
      </p>
      <AttachmentLink justification={justification} />
    </>
  );
}
