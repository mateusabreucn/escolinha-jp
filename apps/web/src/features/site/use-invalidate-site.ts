import { useQueryClient } from '@tanstack/react-query';

/**
 * Refetches every cached `/site/*` query (`getApiSite*`): the races of every year, the partners and
 * the settings. Every write calls it, including the ones that close a dialog.
 */
export function useInvalidateSite() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      predicate: ({ queryKey }) => {
        const first: unknown = queryKey[0];
        const id =
          typeof first === 'object' && first !== null && '_id' in first ? first._id : undefined;
        return typeof id === 'string' && id.startsWith('getApiSite');
      },
    });
}
