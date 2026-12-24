import { getApiEventsByIdResultsOptions, type CompetitionResult } from '@escolinha/api-client';
import { eventDays, RESULT_PHASES, resultPhaseLabels } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { Medal, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { PageActions } from '@/components/ui/page';
import { readApiError } from '@/features/auth/api-error';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import type { StaffEvent } from './event-details';
import { NO_ACCESS, NO_RESULTS, RESULTS_ERROR } from './labels';
import { RemoveResultDialog } from './remove-result-dialog';
import { ResultCard } from './result-card';
import { ResultDialog } from './result-dialog';

const compare = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { numeric: true });

/**
 * One block per discipline and phase, athletes by name: never by mark, there is no ranking
 * (M7-D27).
 */
function blocks(results: readonly CompetitionResult[]) {
  const sorted = [...results].sort(
    (a, b) =>
      compare(a.discipline.name, b.discipline.name) ||
      compare(a.discipline.id, b.discipline.id) ||
      RESULT_PHASES.indexOf(a.phase) - RESULT_PHASES.indexOf(b.phase) ||
      compare(a.athleteName, b.athleteName),
  );
  const found = new Map<string, { title: string; rows: CompetitionResult[] }>();
  for (const row of sorted) {
    const key = `${row.discipline.id} ${row.phase}`;
    const block = found.get(key) ?? {
      title: `${row.discipline.name} · ${resultPhaseLabels[row.phase]}`,
      rows: [],
    };
    block.rows.push(row);
    found.set(key, block);
  }
  return [...found];
}

type Open = { kind: 'new' } | { kind: 'edit' | 'remove'; row: CompetitionResult };

/**
 * The "Resultados" tab (spec M7 §4.2), from the event's day on. What may be changed comes from
 * each row's `canEdit`; a cancelled event takes no new result (M7-D8).
 */
export function ResultsTab({ event }: { event: StaffEvent }) {
  // The dialog keeps the row it opened with, so a refusal stays on screen after the list is
  // read again.
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const query = useQuery({
    ...getApiEventsByIdResultsOptions({ path: { id: event.id } }),
    retry: false,
  });

  const days = eventDays(event);

  let body: ReactNode;
  if (query.data) {
    body =
      query.data.results.length === 0 ? (
        <EmptyState
          icon={Medal}
          title={NO_RESULTS}
          {...(event.cancelledAt === null && {
            description: 'Use “Lançar resultado” para registrar o primeiro.',
          })}
        />
      ) : (
        blocks(query.data.results).map(([key, block]) => (
          <section key={key} className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{block.title}</h2>
            <ul aria-label={block.title} className="grid gap-3 xl:grid-cols-2">
              {block.rows.map((row) => (
                <ResultCard
                  key={row.id}
                  row={row}
                  showDate={days.length > 1}
                  onEdit={() => setOpen({ kind: 'edit', row })}
                  onRemove={() => setOpen({ kind: 'remove', row })}
                />
              ))}
            </ul>
          </section>
        ))
      );
  } else if (query.isPending) {
    body = <LoadingNote />;
  } else if (readApiError(query.error)?.code === 'forbidden') {
    body = <p>{NO_ACCESS}</p>;
  } else {
    body = <RetryNote message={RESULTS_ERROR} onRetry={() => void query.refetch()} />;
  }

  return (
    <>
      {event.cancelledAt === null && query.data && (
        <PageActions>
          <Button type="button" onClick={() => setOpen({ kind: 'new' })}>
            <Plus aria-hidden className="size-4" />
            Lançar resultado
          </Button>
        </PageActions>
      )}
      {body}
      {open && open.kind !== 'remove' && (
        <ResultDialog
          event={event}
          row={open.kind === 'edit' ? open.row : null}
          recorded={query.data?.results ?? []}
          onClose={close}
        />
      )}
      {open?.kind === 'remove' && <RemoveResultDialog row={open.row} onClose={close} />}
    </>
  );
}
