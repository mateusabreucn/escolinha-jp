import { useQueryClient } from '@tanstack/react-query';

/** Refetches every cached training query: the library and each training. */
export function useInvalidateTrainings() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      predicate: ({ queryKey }) => {
        const first: unknown = queryKey[0];
        const id =
          typeof first === 'object' && first !== null && '_id' in first ? first._id : undefined;
        return typeof id === 'string' && id.startsWith('getApiTrainings');
      },
    });
}
