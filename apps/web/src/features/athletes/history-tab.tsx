import {
  getApiAthletesByIdHistoryInfiniteOptions,
  type AthleteHistoryEntry,
} from '@escolinha/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { readApiError } from '@/features/auth/api-error';
import { formatDateTime } from '@/lib/format-date-time';
import { FIELD_LABELS, NO_ACCESS, historyActionLabel } from './labels';

/** The pt-BR names of the fields an entry changed; fields without a name here are left out. */
function changedFields(entry: AthleteHistoryEntry): string[] {
  const names = entry.changes.flatMap((change) => FIELD_LABELS[change.field] ?? []);
  return [...new Set(names)];
}

function EntryItem({ entry }: { entry: AthleteHistoryEntry }) {
  const when = formatDateTime(entry.createdAt);
  const action = historyActionLabel(entry.action);
  const fields = changedFields(entry);
  return (
    <li aria-label={`${action}, ${when}`}>
      <Card className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <p className="font-semibold">{action}</p>
          <time dateTime={entry.createdAt} className="text-sm text-muted-foreground">
            {when}
          </time>
        </div>
        <p className="text-sm">
          <span className="text-muted-foreground">Por </span>
          <span className="font-medium">{entry.actor?.fullName ?? 'Sistema'}</span>
        </p>
        {fields.length > 0 && (
          <p className="text-sm text-muted-foreground">Campos alterados: {fields.join(', ')}</p>
        )}
      </Card>
    </li>
  );
}

/** The "Histórico" tab (management and admin): the audit entries about the athlete, newest first. */
export function HistoryTab({ athleteId }: { athleteId: string }) {
  const history = useInfiniteQuery({
    ...getApiAthletesByIdHistoryInfiniteOptions({ path: { id: athleteId }, query: { limit: 25 } }),
    initialPageParam: { path: { id: athleteId } },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
  });

  if (history.isError) {
    return readApiError(history.error)?.code === 'forbidden' ? (
      <p>{NO_ACCESS}</p>
    ) : (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p>Não foi possível carregar o histórico.</p>
        <Button type="button" variant="outline" onClick={() => void history.refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  }
  if (history.isPending) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    );
  }
  const entries = history.data.pages.flatMap((page) => page.entries);
  if (entries.length === 0) return <p className="text-muted-foreground">Nenhum registro ainda.</p>;

  return (
    <div className="flex flex-col gap-4">
      <ul aria-label="Histórico" className="flex flex-col gap-3">
        {entries.map((entry) => (
          <EntryItem key={entry.id} entry={entry} />
        ))}
      </ul>
      {history.hasNextPage && (
        <Button
          type="button"
          variant="outline"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {history.isFetchingNextPage ? 'Carregando…' : 'Ver registros anteriores'}
        </Button>
      )}
    </div>
  );
}
