import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { documentFileUrl } from './labels';

/** Opens the file through the API in a new tab; the name is shown as plain text. */
export function DocumentFileLink({ id, name }: { id: string; name: string }) {
  return (
    <Button asChild variant="link" size="flush">
      <a
        href={documentFileUrl(id)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Abrir ${name} (abre em uma nova aba)`}
      >
        <span className="break-all">{name}</span>
        <ExternalLink aria-hidden="true" />
      </a>
    </Button>
  );
}
