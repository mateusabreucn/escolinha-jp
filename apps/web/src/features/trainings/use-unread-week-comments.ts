import { getApiAssignmentsWeekOptions } from '@escolinha/api-client';
import { can, currentIsoWeek, type Actor } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';

/**
 * Unread comments in this week's scheduled trainings, for the badge on "Minha semana" (M5-D22).
 * The same query as the page on its current week; zero for whoever has no such page.
 */
export function useUnreadWeekComments(actor: Actor | null): number {
  const week = useQuery({
    ...getApiAssignmentsWeekOptions({ query: { week: currentIsoWeek(new Date()) } }),
    enabled: actor !== null && can(actor, 'assignments.readWeek'),
    retry: false,
    // The panel is left open on a phone: coming back to it asks again.
    refetchOnWindowFocus: true,
  });
  return week.data?.assignments.reduce((sum, item) => sum + item.unreadComments, 0) ?? 0;
}
