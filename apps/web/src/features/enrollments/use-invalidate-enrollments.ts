import { useQueryClient } from '@tanstack/react-query';

/**
 * Refetches every cached enrollment query: the queue, one enrollment and its approval preview.
 * The generated query keys carry `_id: 'getApiEnrollments…'`.
 */
export function useInvalidateEnrollments() {
  return useInvalidateQueries(['getApiEnrollments']);
}

/**
 * Approving creates an athlete and files its documents, so it also refreshes the athletes (list,
 * profiles, folders) and the document review queue, not only the enrollments.
 */
export function useInvalidateAfterApproval() {
  return useInvalidateQueries(['getApiEnrollments', 'getApiAthletes', 'getApiDocuments']);
}

function useInvalidateQueries(prefixes: readonly string[]) {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      predicate: ({ queryKey }) => {
        const first: unknown = queryKey[0];
        const id =
          typeof first === 'object' && first !== null && '_id' in first ? first._id : undefined;
        return typeof id === 'string' && prefixes.some((prefix) => id.startsWith(prefix));
      },
    });
}
