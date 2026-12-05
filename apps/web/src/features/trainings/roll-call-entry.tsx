import { ClipboardCheck } from 'lucide-react';
import { Link } from 'react-router';
import {
  NOT_OPEN_YET,
  START_ROLL_CALL,
  rollCallPath,
  rollCallProgress,
} from '@/features/attendance/labels';
import { todayInBrazil } from '@/lib/format-day';

const entryClass =
  'flex min-h-11 items-center gap-2 self-start rounded-md px-1 text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/**
 * "Fazer chamada", or the progress of an opened roll call, linking to `/chamada/:id`. Before the
 * training's day (Rio Verde calendar) the API refuses to open it (M6-D4), so nothing is offered,
 * or `notYet` explains it when asked to.
 */
export function RollCallEntry({
  assignmentId,
  date,
  progress,
  explainNotYet = false,
}: {
  assignmentId: string;
  date: string;
  progress: { marked: number; expected: number } | null;
  explainNotYet?: boolean;
}) {
  if (progress === null && date > todayInBrazil()) {
    return explainNotYet ? <p className="text-sm text-muted-foreground">{NOT_OPEN_YET}</p> : null;
  }
  return (
    <Link to={rollCallPath(assignmentId)} className={entryClass}>
      <ClipboardCheck aria-hidden className="size-4" />
      {progress === null ? START_ROLL_CALL : rollCallProgress(progress.marked, progress.expected)}
    </Link>
  );
}
