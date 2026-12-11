import { useQueryClient } from '@tanstack/react-query';

/**
 * Refetches every cached inventory and loan query (`getApiInventory*`, `getApiLoans*`,
 * `getApiAthletesByIdLoans`). Mutations on items, variants, movements, or loans affect lists,
 * detail, low stock, ledger, summary, and athlete profile loans.
 */
export function useInvalidateInventory() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      predicate: ({ queryKey }) => {
        const first: unknown = queryKey[0];
        const id =
          typeof first === 'object' && first !== null && '_id' in first ? first._id : undefined;
        return (
          typeof id === 'string' &&
          (id.startsWith('getApiInventory') ||
            id.startsWith('getApiLoans') ||
            id === 'getApiAthletesByIdLoans')
        );
      },
    });
}
