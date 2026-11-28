import { useQueryClient } from '@tanstack/react-query';

/**
 * Refetches every cached catalog list. The generated query keys carry `_id: 'getApiCatalogs…'`,
 * and screens share lists (disciplines need the modalities), so all of them go stale together.
 */
export function useInvalidateCatalogs() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      predicate: ({ queryKey }) => {
        const first: unknown = queryKey[0];
        const id =
          typeof first === 'object' && first !== null && '_id' in first ? first._id : undefined;
        return typeof id === 'string' && id.startsWith('getApiCatalogs');
      },
    });
}
