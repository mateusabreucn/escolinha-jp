import { getApiMeEventNoticesOptions, type EventNotices } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';

export type AthleteNotices = EventNotices['athletes'][number];

/**
 * What waits for the athletes the user acts for (M7-D12). One answer for the tab badge, the
 * "Convocações e avisos" block, the area switcher and the "Hoje" card.
 */
export function useEventNotices({
  enabled = true,
  refetchOnMount,
}: { enabled?: boolean; refetchOnMount?: 'always' } = {}) {
  return useQuery({
    ...getApiMeEventNoticesOptions(),
    enabled,
    retry: false,
    // The panel is left open on a phone: coming back to it asks again.
    refetchOnWindowFocus: true,
    ...(refetchOnMount && { refetchOnMount }),
  });
}

/** The count of one athlete: what waits for an answer plus the convocations not opened yet. */
export function eventNewsCount(notices: EventNotices | undefined, athleteId: string): number {
  const athlete = notices?.athletes.find((entry) => entry.athleteId === athleteId);
  return athlete ? athlete.actions.length + athlete.unseen.length : 0;
}
