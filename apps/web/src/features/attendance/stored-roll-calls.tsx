import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { longDay } from '@/features/trainings/assignment-labels';
import { todayInBrazil } from '@/lib/format-day';
import { cn } from '@/lib/utils';
import { OPEN_STORED_ROLL_CALL } from './labels';
import { readOfferedRollCalls, type StoredRollCall } from './offline-db';
import { targetOf, targetPath } from './source';

/**
 * The way back to a roll call kept on this phone, for the session error screen when `/auth/me` got
 * no answer (M6-D6). It only links: the roll call route decides what opens. Nothing is shown
 * when there is nothing to offer or the browser refuses the database.
 */
export function StoredRollCalls() {
  const [rollCalls, setRollCalls] = useState<StoredRollCall[]>([]);
  const headingId = useId();
  useEffect(() => {
    let active = true;
    readOfferedRollCalls(todayInBrazil())
      .then((found) => active && setRollCalls(found))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Every offered roll call names its source (`isListable`).
  const offered = rollCalls.flatMap((rollCall) => {
    const target = targetOf(rollCall);
    return target ? [{ ...rollCall, path: targetPath(target) }] : [];
  });
  const [first, ...others] = offered;
  if (!first) return null;
  if (others.length === 0) {
    return (
      <Button asChild variant="secondary">
        <Link to={first.path}>{OPEN_STORED_ROLL_CALL}</Link>
      </Button>
    );
  }
  return (
    <section aria-labelledby={headingId} className="flex w-full flex-col gap-2">
      <h2 id={headingId} className="text-lg font-semibold">
        {OPEN_STORED_ROLL_CALL}
      </h2>
      <ul className="flex flex-col gap-2">
        {offered.map(({ sessionId, path, header }) => (
          <li key={sessionId}>
            <Link
              to={path}
              className={cn(
                'flex min-h-11 flex-col rounded-md border border-border p-3 hover:bg-muted',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
              )}
            >
              <span className="break-words font-semibold text-primary">{header.title}</span>
              <span className="break-words">{header.targetName}</span>
              <span className="text-sm text-muted-foreground">{longDay(header.date)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
