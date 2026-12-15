import { getApiAttendanceMonthsByMonthOptions } from '@escolinha/api-client';
import { monthOf } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

/**
 * Whether the month of a roll call still takes changes (M6-D11, D12), read beside the screen: it
 * never waits for it. While the first request is pending, or when it failed, nothing is closed and
 * the screen behaves as it does without signal; the API stays the one that refuses. What an earlier
 * read said is kept when a later one fails: a month known to be closed stays locked.
 *
 * It is read again when the app comes back to the foreground or online, when the number of refused
 * marks changes and when a reopening reaches its end. `clockOffsetMs` puts the phone's
 * clock on the server's.
 */
export function useRollCallMonth(date: string, clockOffsetMs: number, refusedMarks: number) {
  const query = useQuery({
    ...getApiAttendanceMonthsByMonthOptions({ path: { month: monthOf(date) } }),
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });
  const { refetch } = query;
  const view = query.data;
  const closesAt =
    view?.status === 'reopened'
      ? view.reopenings.find((reopening) => reopening.active)?.closesAt
      : undefined;
  // A reopening past its end is closed, whatever the last answer said.
  const ended = closesAt !== undefined && Date.parse(closesAt) <= Date.now() + clockOffsetMs;
  const [wakeUps, setWakeUps] = useState(0);

  useEffect(() => {
    if (closesAt === undefined || ended) return;
    const timer = setTimeout(
      () => {
        setWakeUps((count) => count + 1);
        void refetch();
      },
      Date.parse(closesAt) - Date.now() - clockOffsetMs,
    );
    return () => clearTimeout(timer);
  }, [closesAt, ended, clockOffsetMs, refetch, wakeUps]);

  useEffect(() => {
    if (refusedMarks > 0) void refetch();
  }, [refusedMarks, refetch]);

  return {
    closed: view?.status === 'closed' || ended,
    reopenedUntil: ended ? undefined : closesAt,
    refetch: () => void refetch(),
  };
}
