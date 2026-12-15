import { getApiAthletesByIdWeekOptions } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';

/** One athlete's training week (M5-D20). The tab badge and the tab itself share the query. */
export function useAthleteWeek(
  athleteId: string,
  week: string,
  refetchOnMount?: 'always',
  enabled = true,
) {
  return useQuery({
    ...getApiAthletesByIdWeekOptions({ path: { id: athleteId }, query: { week } }),
    enabled,
    retry: false,
    // The panel is left open on a phone: coming back to it asks again.
    refetchOnWindowFocus: true,
    ...(refetchOnMount && { refetchOnMount }),
  });
}
