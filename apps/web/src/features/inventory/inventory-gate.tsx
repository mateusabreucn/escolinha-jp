import { can } from '@escolinha/shared';
import type { ReactNode } from 'react';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LoadingNote } from '@/features/groups/ui-parts';
import { INVENTORY_NO_ACCESS } from './labels';

/**
 * Renders children only for staff who can access inventory (`inventoryItems.list`, M8-D20).
 * Coaches and families get the forbidden message and never trigger inventory queries.
 */
export function InventoryGate({ children }: { children: ReactNode }) {
  const { actor, status } = useCurrentActor();
  if (status === 'loading') return <LoadingNote />;
  if (actor === null || !can(actor, 'inventoryItems.list')) {
    return <p>{INVENTORY_NO_ACCESS}</p>;
  }
  return children;
}
