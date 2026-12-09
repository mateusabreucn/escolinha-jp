import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { ROLL_CALL_QUERY_PREFIX } from './query-keys';

/** The generated query ids that read attendance or justifications. */
const GENERATED_PREFIXES = [
  'getApiAthletesByIdAttendance',
  'getApiAttendance',
  'getApiAssignmentsByIdAttendance',
  'getApiEventsByIdAttendance',
];

function readsAttendance(queryKey: QueryKey): boolean {
  if (ROLL_CALL_QUERY_PREFIX.every((part, index) => queryKey[index] === part)) return true;
  const first: unknown = queryKey[0];
  const id = typeof first === 'object' && first !== null && '_id' in first ? first._id : undefined;
  return typeof id === 'string' && GENERATED_PREFIXES.some((prefix) => id.startsWith(prefix));
}

/**
 * Reads attendance again after a justification changes: the athlete's month and list, the decider's
 * queue, the report and the roll call, whose effective statuses derive from it (M6-D15).
 */
export function useInvalidateAttendance() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({ predicate: (query) => readsAttendance(query.queryKey) });
}
