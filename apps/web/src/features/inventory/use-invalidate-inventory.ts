import { useQueryClient } from '@tanstack/react-query';

/**
 * Refetches every cached inventory query (`getApiInventory*`).
 * Mutations on items, variants, or movements affect lists, detail, low stock, ledger, and summary.
 */
export function useInvalidateInventory() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      predicate: ({ queryKey }) => {
        const first: unknown = queryKey[0];
        const id =
          typeof first === 'object' && first !== null && '_id' in first ? first._id : undefined;
        return typeof id === 'string' && id.startsWith('getApiInventory');
      },
    });
}
