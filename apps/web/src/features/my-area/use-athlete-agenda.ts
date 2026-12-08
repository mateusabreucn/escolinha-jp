import { getApiAthletesByIdEventsOptions } from '@escolinha/api-client';
import { isoWeekRange } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';

/** The events of one athlete's week (M7-D14), next to the training week. */
export function useAthleteAgenda(athleteId: string, week: string) {
  const { start, end } = isoWeekRange(week);
  return useQuery({
    ...getApiAthletesByIdEventsOptions({
      path: { id: athleteId },
      query: { from: start, to: end },
    }),
    retry: false,
    refetchOnMount: 'always',
  });
}
