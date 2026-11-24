import { useQueryClient } from '@tanstack/react-query';

/** Refetches every cached users list; the generated query keys all carry `_id: 'getApiUsers'`. */
export function useInvalidateUsers() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [{ _id: 'getApiUsers' }] });
}
