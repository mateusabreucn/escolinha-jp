import { getApiAthletesByIdWeekOptions, type AthleteWeek } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';

/** One athlete's training week (M5-D20). The tab badge and the tab itself share the query. */
export function useAthleteWeek(athleteId: string, week: string, refetchOnMount?: 'always') {
  return useQuery({
    ...getApiAthletesByIdWeekOptions({ path: { id: athleteId }, query: { week } }),
    retry: false,
    // The panel is left open on a phone: coming back to it asks again.
    refetchOnWindowFocus: true,
    ...(refetchOnMount && { refetchOnMount }),
  });
}

/** What is new in a week (M5-D22): trainings not opened yet, plus unread comments. */
export function newsCount(week: AthleteWeek | undefined): number {
  return (week?.assignments ?? []).reduce(
    (sum, assignment) => sum + (assignment.seen ? 0 : 1) + assignment.unreadComments,
    0,
  );
}
