import {
  getApiAssignmentsByIdAttendanceQueryKey,
  getApiAssignmentsWeekQueryKey,
  getApiEventsByIdAttendanceQueryKey,
} from '@escolinha/api-client';
import type { QueryClient } from '@tanstack/react-query';
import type { RollCallTarget } from './source';

/**
 * Reads the counts of a roll call again after it changed: for a training, the cards of every week
 * and its "Chamada" section; for an event day, the "Chamada" tab of the event.
 */
export function invalidateRollCallCounts(queryClient: QueryClient, target: RollCallTarget) {
  if (target.kind === 'event') {
    void queryClient.invalidateQueries({
      queryKey: getApiEventsByIdAttendanceQueryKey({ path: { id: target.eventId } }),
    });
    return;
  }
  void queryClient.invalidateQueries({ queryKey: getApiAssignmentsWeekQueryKey() });
  void queryClient.invalidateQueries({
    queryKey: getApiAssignmentsByIdAttendanceQueryKey({ path: { id: target.assignmentId } }),
  });
}
