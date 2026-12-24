import { isoWeekRange } from '@escolinha/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { formatDay } from '@/lib/format-day';
import { dayHeading, shiftWeek } from './assignment-labels';

/** The week on screen, with the way to the ones around it and back to this one. */
export function WeekNavigator({
  week,
  current,
  onChange,
}: {
  week: string;
  current: string;
  onChange: (week: string) => void;
}) {
  const { start, end } = isoWeekRange(week);
  return (
    <nav aria-label="Semana" className="flex flex-col gap-2 md:w-72 md:gap-1">
      <p aria-live="polite" className="text-center text-sm font-medium md:text-left">
        {formatDay(start)} a {formatDay(end)}
      </p>
      <div className="grid grid-cols-[auto_1fr_auto] gap-2">
        <Button
          type="button"
          variant="secondary"
          aria-label="Semana anterior"
          onClick={() => onChange(shiftWeek(week, -1))}
        >
          <ChevronLeft aria-hidden className="size-5" />
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={week === current}
          onClick={() => onChange(current)}
        >
          Esta semana
        </Button>
        <Button
          type="button"
          variant="secondary"
          aria-label="Próxima semana"
          onClick={() => onChange(shiftWeek(week, 1))}
        >
          <ChevronRight aria-hidden className="size-5" />
        </Button>
      </div>
    </nav>
  );
}

interface Dated {
  id: string;
  date: string;
  startTime: string | null;
}

/** The days that have something, Monday first, each in the order of its start times. */
function byDay<T extends Dated>(assignments: T[]): [string, T[]][] {
  const sorted = [...assignments].sort(
    (a, b) =>
      a.date.localeCompare(b.date) || (a.startTime ?? '99').localeCompare(b.startTime ?? '99'),
  );
  const days = new Map<string, T[]>();
  for (const assignment of sorted) {
    days.set(assignment.date, [...(days.get(assignment.date) ?? []), assignment]);
  }
  return [...days];
}

function Day({ day, children }: { day: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-2">
      <h2 id={headingId} className="text-lg font-semibold">
        {dayHeading(day)}
      </h2>
      <ul className="flex flex-col gap-2">{children}</ul>
    </section>
  );
}

/** A week of scheduled trainings as cards under each day, side by side. `card` renders one `li`. */
export function WeekDays<T extends Dated>({
  assignments,
  card,
}: {
  assignments: T[];
  card: (assignment: T) => ReactNode;
}) {
  return (
    <div className="grid items-start gap-6 md:grid-cols-[repeat(auto-fill,minmax(18rem,1fr))]">
      {byDay(assignments).map(([day, ofDay]) => (
        <Day key={day} day={day}>
          {ofDay.map(card)}
        </Day>
      ))}
    </div>
  );
}
