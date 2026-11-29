import { can } from '@escolinha/shared';
import type { ReactNode } from 'react';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { NO_ACCESS } from './labels';

/**
 * Shows the children only to who may manage the catalogs. Hiding is a convenience: the API
 * checks every request, and its 403 shows the same message on the screens.
 */
export function CatalogsGate({ children }: { children: ReactNode }) {
  const { actor, status } = useCurrentActor();
  if (status === 'loading') {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    );
  }
  if (actor === null || !can(actor, 'catalogs.manage')) return <p>{NO_ACCESS}</p>;
  return children;
}
