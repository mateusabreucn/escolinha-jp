import { can } from '@escolinha/shared';
import type { ReactNode } from 'react';
import { Page } from '@/components/ui/page';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { BACK_TO_SETTINGS, NO_ACCESS } from './labels';

/**
 * Shows the children only to who may manage the catalogs. Hiding is a convenience: the API
 * checks every request, and its 403 shows the same message on the screens.
 */
export function CatalogsGate({
  title,
  children,
}: {
  /** The title of the screen, when the children are a whole `Page` of their own. */
  title?: string;
  children: ReactNode;
}) {
  const { actor, status } = useCurrentActor();
  if (status !== 'loading' && actor !== null && can(actor, 'catalogs.manage')) return children;

  const note =
    status === 'loading' ? (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    ) : (
      <p>{NO_ACCESS}</p>
    );
  if (title === undefined) return note;
  return (
    <Page title={title} back={BACK_TO_SETTINGS}>
      {note}
    </Page>
  );
}
