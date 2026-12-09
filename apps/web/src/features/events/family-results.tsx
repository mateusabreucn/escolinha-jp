import { getApiEventsByIdResultsOptions, type CompetitionResult } from '@escolinha/api-client';
import { eventDays, RESULT_PHASES, resultPhaseLabels } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { NO_RESULTS, RESULTS_ERROR } from './labels';
import { RemoveResultDialog } from './remove-result-dialog';
import { ResultCard } from './result-card';
import { ResultDialog } from './result-dialog';

type Open = { kind: 'new' } | { kind: 'edit' | 'remove'; row: CompetitionResult };

/**
 * One athlete's results on the family event page, from the event's first day (M7-D14, D17). What
 * may be changed comes from each row's `canEdit`: never a row entered by staff (M7-D18).
 */
export function FamilyResults({
  event,
  participationId,
  open: takesNew,
}: {
  event: { id: string; startsAt: string; endsAt: string };
  participationId: string;
  /** False on a cancelled event, which takes no new result (M7-D8). */
  open: boolean;
}) {
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const query = useQuery({
    ...getApiEventsByIdResultsOptions({ path: { id: event.id } }),
    retry: false,
  });
  const rows = (query.data?.results ?? [])
    .filter((row) => row.participationId === participationId)
    .sort(
      (a, b) =>
        a.discipline.name.localeCompare(b.discipline.name, 'pt-BR', { numeric: true }) ||
        RESULT_PHASES.indexOf(a.phase) - RESULT_PHASES.indexOf(b.phase),
    );

  let body: ReactNode;
  if (query.data) {
    body =
      rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{NO_RESULTS}</p>
      ) : (
        <ul aria-label="Resultados" className="flex flex-col gap-3">
          {rows.map((row) => (
            <ResultCard
              key={row.id}
              row={row}
              showDate={eventDays(event).length > 1}
              title={`${row.discipline.name} · ${resultPhaseLabels[row.phase]}`}
              onEdit={() => setOpen({ kind: 'edit', row })}
              onRemove={() => setOpen({ kind: 'remove', row })}
            />
          ))}
        </ul>
      );
  } else if (query.isPending) {
    body = <LoadingNote />;
  } else {
    body = <RetryNote message={RESULTS_ERROR} onRetry={() => void query.refetch()} />;
  }

  return (
    <section aria-label="Resultados do atleta" className="flex min-w-0 flex-col gap-2">
      <h2 className="font-semibold">Resultados</h2>
      {body}
      {takesNew && query.data && (
        <Button type="button" className="self-start" onClick={() => setOpen({ kind: 'new' })}>
          <Plus aria-hidden className="size-4" />
          Lançar meu resultado
        </Button>
      )}
      {open && open.kind !== 'remove' && (
        <ResultDialog
          event={event}
          participationId={participationId}
          row={open.kind === 'edit' ? open.row : null}
          recorded={query.data?.results ?? []}
          onClose={close}
        />
      )}
      {open?.kind === 'remove' && <RemoveResultDialog row={open.row} onClose={close} />}
    </section>
  );
}
