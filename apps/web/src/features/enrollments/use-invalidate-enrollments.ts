import { useQueryClient } from '@tanstack/react-query';

/**
 * Refetches every cached enrollment query: the queue, one enrollment and its approval preview.
 * The generated query keys carry `_id: 'getApiEnrollments…'`.
 */
export function useInvalidateEnrollments() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      predicate: ({ queryKey }) => {
        const first: unknown = queryKey[0];
        const id =
          typeof first === 'object' && first !== null && '_id' in first ? first._id : undefined;
        return typeof id === 'string' && id.startsWith('getApiEnrollments');
      },
    });
}
