import { useQueryClient } from '@tanstack/react-query';

const READ_AGAIN = ['getApiAthletesByIdRecords', 'getApiAthletesByIdMarks'];

/** After a write, or its refusal: the records and the histories are read again. */
export function useInvalidateMarks() {
  const queryClient = useQueryClient();
  return () =>
    void queryClient.invalidateQueries({
      predicate: ({ queryKey }) =>
        READ_AGAIN.includes((queryKey[0] as { _id?: string } | undefined)?._id ?? ''),
    });
}
