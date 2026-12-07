import { getApiAttendanceJustificationsOptions } from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { PENDING_QUEUE_QUERY } from './query-keys';

/** Who opens the report opens the decider's queue (M6 spec §4.2); nobody else asks for it. */
export function canOpenFrequency(actor: Actor | null): actor is Actor {
  return actor !== null && can(actor, 'attendance.report', { kind: 'report' });
}

/**
 * How many pending justifications this user can decide, for the badge on "Frequência" and its
 * tab. The same query as the queue, so a decision takes the count down at once; zero, with no
 * request, for whoever has no such screen.
 */
export function useDecidableJustifications(actor: Actor | null): number {
  const queue = useQuery({
    ...getApiAttendanceJustificationsOptions(PENDING_QUEUE_QUERY),
    enabled: canOpenFrequency(actor),
    retry: false,
    // The panel is left open on a phone: coming back to it asks again.
    refetchOnWindowFocus: true,
  });
  return queue.data?.justifications.filter((justification) => justification.canDecide).length ?? 0;
}
