import { getApiAssignmentsNewsOptions } from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';

/**
 * What is new on "Minha semana" in the 14 days back and 7 ahead (DEV-178): the unread comments
 * and the week to open the screen on. Nothing for whoever has no such page.
 */
export function useWeekNews(actor: Actor | null): { total: number; firstNewsWeek: string | null } {
  const news = useQuery({
    ...getApiAssignmentsNewsOptions(),
    enabled: actor !== null && can(actor, 'assignments.readWeek'),
    retry: false,
    // The panel is left open on a phone: coming back to it asks again.
    refetchOnWindowFocus: true,
  });
  return { total: news.data?.total ?? 0, firstNewsWeek: news.data?.firstNewsWeek ?? null };
}
