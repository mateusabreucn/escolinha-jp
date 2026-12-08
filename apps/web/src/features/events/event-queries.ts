import {
  getApiCatalogsCategoriesOptions,
  getApiEventsByIdQueryKey,
  type EventFullView,
} from '@escolinha/api-client';
import { can } from '@escolinha/shared';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCurrentActor } from '@/features/auth/use-current-actor';

/** The categories by name. Only who manages the catalogs may ask for the deactivated ones. */
export function useCategories() {
  const { actor } = useCurrentActor();
  return useQuery({
    ...getApiCatalogsCategoriesOptions(
      can(actor, 'catalogs.manage') ? { query: { includeInactive: 'true' } } : undefined,
    ),
    retry: false,
  });
}

const queryName = (queryKey: readonly unknown[]): unknown => {
  const first = queryKey[0];
  return typeof first === 'object' && first !== null && '_id' in first ? first._id : undefined;
};

/** Every cached month and filter of the list, so a change shows wherever the event appears. */
export function invalidateEventLists(queryClient: QueryClient) {
  return queryClient.invalidateQueries({
    predicate: ({ queryKey }) => queryName(queryKey) === 'getApiEvents',
  });
}

/**
 * After a change to an event: its page takes the view the API answered with, so it never flashes
 * the old one, and the lists are read again.
 */
export function useSavedEvent() {
  const queryClient = useQueryClient();
  return (saved: EventFullView) => {
    queryClient.setQueryData(getApiEventsByIdQueryKey({ path: { id: saved.id } }), saved);
    void invalidateEventLists(queryClient);
  };
}
