import { useQueryClient } from '@tanstack/react-query';

const READ_AGAIN = ['getApiEventsByIdResults', 'getApiEventsById'];

/** After a write, or its refusal: the results and the event (it may have been cancelled). */
export function useInvalidateResults() {
  const queryClient = useQueryClient();
  return () =>
    void queryClient.invalidateQueries({
      predicate: ({ queryKey }) =>
        READ_AGAIN.includes((queryKey[0] as { _id?: string } | undefined)?._id ?? ''),
    });
}
