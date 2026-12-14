import { can } from '@escolinha/shared';
import type { ReactNode } from 'react';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LoadingNote } from '@/features/groups/ui-parts';
import { SITE_NO_ACCESS } from './labels';

/**
 * Renders children only for who holds `site.manage` (management and admin, M9-D13). Anyone else
 * gets the forbidden message and never triggers a site query; the API checks every request anyway.
 */
export function SiteGate({ children }: { children: ReactNode }) {
  const { actor, status } = useCurrentActor();
  if (status === 'loading') return <LoadingNote />;
  if (actor === null || !can(actor, 'site.manage')) return <p>{SITE_NO_ACCESS}</p>;
  return children;
}
