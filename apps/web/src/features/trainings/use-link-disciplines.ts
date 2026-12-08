import { getApiCatalogsDisciplinesOptions } from '@escolinha/api-client';
import { can } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { useCurrentActor } from '@/features/auth/use-current-actor';

/**
 * The disciplines an exercise may be linked to (M7-D21). Management also reads the deactivated
 * ones, to name a link made before; the API refuses that read to a coach.
 */
export function useLinkDisciplines(enabled: boolean) {
  const { actor } = useCurrentActor();
  return useQuery({
    ...getApiCatalogsDisciplinesOptions(
      actor && can(actor, 'catalogs.manage') ? { query: { includeInactive: 'true' } } : undefined,
    ),
    enabled,
    retry: false,
  });
}
