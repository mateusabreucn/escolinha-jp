import {
  getApiAssignmentsByIdAttendanceQueryKey,
  getApiAssignmentsWeekQueryKey,
} from '@escolinha/api-client';
import type { QueryClient } from '@tanstack/react-query';

/**
 * Reads the counts of a roll call again after it changed: the cards of every week and the
 * "Chamada" section of its scheduled training.
 */
export function invalidateRollCallCounts(queryClient: QueryClient, assignmentId: string) {
  void queryClient.invalidateQueries({ queryKey: getApiAssignmentsWeekQueryKey() });
  void queryClient.invalidateQueries({
    queryKey: getApiAssignmentsByIdAttendanceQueryKey({ path: { id: assignmentId } }),
  });
}
