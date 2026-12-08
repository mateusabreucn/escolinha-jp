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

function invalidateByName(queryClient: QueryClient, names: readonly string[]) {
  return queryClient.invalidateQueries({
    predicate: ({ queryKey }) => names.includes(queryName(queryKey) as string),
  });
}

/**
 * Every cached month and filter of the list, so a change shows wherever the event appears, and the
 * queue behind the badge on "Eventos", which leaves out cancelled events.
 */
export function invalidateEventLists(queryClient: QueryClient) {
  return invalidateByName(queryClient, ['getApiEvents', 'getApiTravelAuthorizations']);
}

/** What families see of events: the agenda weeks and the notices. */
export function useInvalidateFamilyEvents() {
  const queryClient = useQueryClient();
  return () => invalidateByName(queryClient, ['getApiAthletesByIdEvents', 'getApiMeEventNotices']);
}

/**
 * After a change to a participation or to its authorization: the participant list, the event (its
 * count, "Excluir", the approved authorizations), the versions, the lists and the badge.
 */
export function useInvalidateParticipants() {
  const queryClient = useQueryClient();
  return () => {
    void invalidateByName(queryClient, [
      'getApiEventsByIdParticipations',
      'getApiEventsById',
      'getApiParticipationsByIdTravelAuthorizations',
    ]);
    void invalidateEventLists(queryClient);
  };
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
