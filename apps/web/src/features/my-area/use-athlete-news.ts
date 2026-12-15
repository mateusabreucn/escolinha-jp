import { getApiAthletesByIdNewsOptions } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';

/**
 * What is new for one athlete in the 14 days back and 7 ahead (DEV-178): the number on the
 * "Agenda" tab and the week to open it on. The tab badge, the tab and the switcher share it.
 */
export function useAthleteNews(athleteId: string) {
  return useQuery({
    ...getApiAthletesByIdNewsOptions({ path: { id: athleteId } }),
    retry: false,
    // The panel is left open on a phone: coming back to it asks again.
    refetchOnWindowFocus: true,
  });
}
