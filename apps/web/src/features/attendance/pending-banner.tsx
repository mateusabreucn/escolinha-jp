import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';
import { marksNotSent, marksWaiting } from './labels';
import type { QueuedMark } from './offline-db';
import { targetOf, targetPath } from './source';
import { useQueuedMarks } from './use-offline-queue';

const linkClass =
  'flex min-h-11 items-center gap-1 font-semibold hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/** The roll call that holds this mark. */
function pathOf(mark: QueuedMark | undefined): string {
  const target = mark && targetOf(mark);
  return target ? targetPath(target) : '/semana';
}

/**
 * Shown on every panel screen while this user's roll call queue is not empty (M6-D6), linking to
 * the roll call that holds the oldest mark. Refused marks get their own line.
 */
export function PendingMarksBanner({ userId }: { userId: string | null }) {
  const marks = useQueuedMarks(userId) ?? [];
  const pending = marks.filter((mark) => mark.state === 'pending');
  const failed = marks.filter((mark) => mark.state === 'failed');
  if (pending.length === 0 && failed.length === 0) return null;
  return (
    <div className={cn('flex flex-wrap gap-x-4 bg-accent px-4 text-sm text-accent-foreground')}>
      {pending.length > 0 && (
        <Link to={pathOf(pending[0])} className={linkClass}>
          {marksWaiting(pending.length)}
          <ChevronRight aria-hidden className="size-4 shrink-0" />
        </Link>
      )}
      {failed.length > 0 && (
        <Link to={pathOf(failed[0])} className={linkClass}>
          {marksNotSent(failed.length)}
          <ChevronRight aria-hidden className="size-4 shrink-0" />
        </Link>
      )}
    </div>
  );
}
