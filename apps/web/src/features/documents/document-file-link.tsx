import { ExternalLink } from 'lucide-react';
import { documentFileUrl } from './labels';

/** Opens the file through the API in a new tab; the name is shown as plain text. */
export function DocumentFileLink({ id, name }: { id: string; name: string }) {
  return (
    <a
      href={documentFileUrl(id)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Abrir ${name} (abre em uma nova aba)`}
      className="inline-flex min-h-11 max-w-full items-center gap-2 text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <span className="break-all">{name}</span>
      <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
    </a>
  );
}
