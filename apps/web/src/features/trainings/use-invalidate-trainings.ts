import { useQueryClient } from '@tanstack/react-query';

/** A training's title and content also show in the weeks, scheduled trainings and athlete screens. */
const SHOWS_TRAININGS = ['getApiTrainings', 'getApiAssignments', 'getApiAthletes'];

/** Refetches every cached query that shows a training: the library, each one and where it appears. */
export function useInvalidateTrainings() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      predicate: ({ queryKey }) => {
        const first: unknown = queryKey[0];
        const id =
          typeof first === 'object' && first !== null && '_id' in first ? first._id : undefined;
        return typeof id === 'string' && SHOWS_TRAININGS.some((prefix) => id.startsWith(prefix));
      },
    });
}
