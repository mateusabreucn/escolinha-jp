import { ClipboardCheck } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  NOT_OPEN_YET,
  START_ROLL_CALL,
  rollCallPath,
  rollCallProgress,
} from '@/features/attendance/labels';
import { todayInBrazil } from '@/lib/format-day';
import { cn } from '@/lib/utils';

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
  className,
}: {
  assignmentId: string;
  date: string;
  progress: { marked: number; expected: number } | null;
  explainNotYet?: boolean;
  /** For the link: in a card of the week it is the card's last line. */
  className?: string;
}) {
  if (progress === null && date > todayInBrazil()) {
    return explainNotYet ? <p className="text-sm text-muted-foreground">{NOT_OPEN_YET}</p> : null;
  }
  return (
    <Button asChild variant="link" size="flush" className={cn('self-start', className)}>
      <Link to={rollCallPath(assignmentId)}>
        <ClipboardCheck aria-hidden />
        {progress === null ? START_ROLL_CALL : rollCallProgress(progress.marked, progress.expected)}
      </Link>
    </Button>
  );
}
