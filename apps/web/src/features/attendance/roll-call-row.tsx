import { attendanceStatusLabels, type AttendanceStatus } from '@escolinha/shared';
import { Button } from '@/components/ui/button';
import { Badge } from '@/features/groups/ui-parts';
import { CUSTOMIZED_LABEL } from '@/features/trainings/assignment-labels';
import { cn } from '@/lib/utils';
import { OVERRIDDEN, PENDING_ROW } from './labels';
import type { AttendanceMark, StoredRecord } from './offline-db';

/** P / F / J, in the order of a paper roll call. */
const BUTTONS: { status: AttendanceStatus; letter: string }[] = [
  { status: 'present', letter: 'P' },
  { status: 'absent', letter: 'F' },
  { status: 'excused', letter: 'J' },
];

export interface RowView {
  record: StoredRecord;
  /** The status on screen: the latest tap still queued, else what the server said. */
  shown: AttendanceMark;
  pending: boolean;
}

/**
 * One athlete: name, badges (M6-D5, D15) and three 44 px buttons. The pressed one is filled and
 * announced with `aria-pressed`, so the state is never colour alone; tapping it again clears it.
 * `locked` (closed month) disables every action. The note says why the athlete is excused
 * ("Afastado"), so it shows only while the mark on screen is that.
 */
export function RollCallRow({
  view,
  canRemove,
  locked,
  onMark,
  onRemove,
}: {
  view: RowView;
  canRemove: boolean;
  locked: boolean;
  onMark: (status: AttendanceMark) => void;
  onRemove: () => void;
}) {
  const { record, shown, pending } = view;
  return (
    <li aria-label={record.fullName} className="flex flex-col gap-2 border-b border-border py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 break-words font-medium">{record.fullName}</span>
        {record.note && shown === 'excused' && <Badge>{record.note}</Badge>}
        {record.personalized && <Badge>{CUSTOMIZED_LABEL}</Badge>}
        {record.added && <Badge>Incluído(a) na chamada</Badge>}
        {record.justification === 'accepted' && <Badge tone="accent">Justificado</Badge>}
        {record.justification === 'pending' && <Badge>Justificativa pendente</Badge>}
        {pending && (
          <span className="text-xs font-semibold uppercase text-muted-foreground">
            {PENDING_ROW}
          </span>
        )}
      </div>
      {record.overridden && !pending && (
        <p className="text-sm text-muted-foreground">{OVERRIDDEN}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={`Marcação de ${record.fullName}`} className="flex gap-2">
          {BUTTONS.map(({ status, letter }) => {
            const pressed = shown === status;
            return (
              <button
                key={status}
                type="button"
                aria-label={attendanceStatusLabels[status]}
                aria-pressed={pressed}
                disabled={locked}
                onClick={() => onMark(pressed ? null : status)}
                className={cn(
                  'min-h-11 min-w-11 rounded-md border-2 text-lg font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
                  pressed
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-foreground enabled:hover:bg-muted',
                )}
              >
                {letter}
              </button>
            );
          })}
        </div>
        {canRemove && (
          <Button
            type="button"
            onClick={onRemove}
            disabled={locked}
            variant="link"
            size="flush"
            className="ml-auto"
          >
            Remover da chamada
          </Button>
        )}
      </div>
    </li>
  );
}
