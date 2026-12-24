import type { AttendanceMonthChange, AttendanceMonthReopening } from '@escolinha/api-client';
import { ChevronDown } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { changeDetail, changesSummary, decidedAfterCloseSummary, moment } from './report-labels';

function ChangeLine({ change }: { change: AttendanceMonthChange }) {
  const { what, detail } = changeDetail(change);
  return (
    <li className="flex flex-col gap-0.5 border-t border-border pt-2 text-sm">
      <span className="font-medium wrap-anywhere">{change.athlete.fullName}</span>
      <span>{what}</span>
      {detail && <span className="wrap-anywhere">{detail}</span>}
      <span className="text-muted-foreground">
        {change.author?.fullName ?? 'Sistema'}, {moment(change.at)}
      </span>
    </li>
  );
}

function ChangeList({
  name,
  summary,
  changes,
}: {
  name: string;
  summary: string;
  changes: readonly AttendanceMonthChange[];
}) {
  return (
    <details className="group flex flex-col gap-2">
      <summary className={cn(buttonVariants({ variant: 'link', size: 'flush' }), 'list-none')}>
        {summary}
        <ChevronDown
          aria-hidden
          className="transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <ul aria-label={name} className="flex flex-col gap-2">
        {changes.map((change, index) => (
          <ChangeLine key={`${change.at}-${index}`} change={change} />
        ))}
      </ul>
    </details>
  );
}

/**
 * How one reopening ended (M6-D12): still going, closed by someone, or over on its own. A
 * reopening that expired has no author for its end and may have no `closedAt`: it ended at its
 * deadline, never "still open".
 */
function ending({ active, closedAt, closedBy, closesAt }: AttendanceMonthReopening): string {
  if (active) return `Em andamento: fecha de novo em ${moment(closesAt)}.`;
  if (closedBy) return `Fechada em ${moment(closedAt ?? closesAt)} por ${closedBy.fullName}.`;
  return `Encerrada em ${moment(closedAt ?? closesAt)}, no fim do prazo.`;
}

/** Each reopening of the month: who, when, why, how it ended and the changes made through it. */
export function Reopenings({ reopenings }: { reopenings: readonly AttendanceMonthReopening[] }) {
  if (reopenings.length === 0) return null;
  return (
    <ul aria-label="Reaberturas" className="flex flex-col gap-3">
      {reopenings.map((reopening) => (
        <li
          key={reopening.id}
          className="flex flex-col gap-1 rounded-lg border border-border p-3 text-sm"
        >
          <p className="font-medium wrap-anywhere">
            Reaberta após o prazo em {moment(reopening.reopenedAt)} por{' '}
            {reopening.reopenedBy.fullName}
          </p>
          <p className="whitespace-pre-line wrap-anywhere">Motivo: {reopening.reason}</p>
          <p>{ending(reopening)}</p>
          {reopening.changes.length > 0 ? (
            <ChangeList
              name="Alterações"
              summary={changesSummary(reopening.changes.length)}
              changes={reopening.changes}
            />
          ) : (
            <p className="text-muted-foreground">Nenhuma alteração registrada.</p>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The decisions made after the close with no reopening, which M6-D11 allows (M6-D12). */
export function DecidedAfterClose({ changes }: { changes: readonly AttendanceMonthChange[] }) {
  if (changes.length === 0) return null;
  return (
    <div>
      <ChangeList
        name="Decididas após o fechamento"
        summary={decidedAfterCloseSummary(changes.length)}
        changes={changes}
      />
    </div>
  );
}
