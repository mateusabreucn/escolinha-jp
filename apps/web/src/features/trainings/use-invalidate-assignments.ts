import { useQueryClient } from '@tanstack/react-query';

/**
 * Refetches every cached assignment query (weeks and single assignments) and every training one:
 * the training's own list of dates, and its `inUse` and lock flags.
 */
export function useInvalidateAssignments() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      predicate: ({ queryKey }) => {
        const first: unknown = queryKey[0];
        const id =
          typeof first === 'object' && first !== null && '_id' in first ? first._id : undefined;
        return (
          typeof id === 'string' &&
          (id.startsWith('getApiAssignments') || id.startsWith('getApiTrainings'))
        );
      },
    });
}
