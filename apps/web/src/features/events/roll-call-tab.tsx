import { getApiEventsByIdAttendanceOptions } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import {
  EVENT_DAYS_ERROR,
  EVENT_NOT_OPEN_YET,
  EVENT_NOT_TAKEN,
  START_ROLL_CALL,
  eventDayLabel,
  rollCallProgress,
} from '@/features/attendance/labels';
import { targetPath } from '@/features/attendance/source';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { longDay } from '@/features/trainings/assignment-labels';
import { todayInBrazil } from '@/lib/format-day';
import type { StaffEvent } from './event-details';

/** The "Chamada" tab (M7 spec §4.2): one row per event day, opening that day's roll call. */
export function RollCallTab({ event }: { event: StaffEvent }) {
  const query = useQuery({
    ...getApiEventsByIdAttendanceOptions({ path: { id: event.id } }),
    retry: false,
    // The counts move on the roll call screen and on other phones.
    refetchOnMount: 'always',
  });
  if (query.isPending) return <LoadingNote />;
  if (!query.data) {
    return <RetryNote message={EVENT_DAYS_ERROR} onRetry={() => void query.refetch()} />;
  }
  const { days } = query.data;
  const today = todayInBrazil();

  return (
    <ul className="flex flex-col gap-2">
      {days.map(({ date, session }, index) => {
        // A cancelled event opens no new roll call; the taken ones can still be read (M7-D35).
        const unavailable =
          session !== null
            ? null
            : event.cancelledAt !== null
              ? EVENT_NOT_TAKEN
              : date > today
                ? EVENT_NOT_OPEN_YET
                : null;
        return (
          <li
            key={date}
            aria-label={longDay(date)}
            className="flex flex-wrap items-center justify-between gap-x-3 rounded-lg border border-border p-3"
          >
            <div className="flex flex-col">
              <span className="font-semibold">{longDay(date)}</span>
              <span className="text-sm text-muted-foreground">
                {eventDayLabel(index + 1, days.length)}
              </span>
            </div>
            {unavailable !== null ? (
              <span className="text-sm text-muted-foreground">{unavailable}</span>
            ) : (
              <Link
                to={targetPath({ kind: 'event', eventId: event.id, date })}
                className="flex min-h-11 items-center text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {session ? rollCallProgress(session.marked, session.expected) : START_ROLL_CALL}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
