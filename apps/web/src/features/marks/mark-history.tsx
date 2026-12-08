import { getApiAthletesByIdMarksOptions, type MarkDiscipline } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { TabError, TabLoading } from '@/features/athletes/tab-states';
import { entryKey, HistoryEntry } from './history-entry';

const HISTORY_ERROR = 'Não foi possível carregar o histórico.';

/** The marks of one discipline, newest first (M7 spec §4.2). */
export function MarkHistory({
  athleteId,
  origin,
  disciplines,
}: {
  athleteId: string;
  origin: 'all' | 'competition';
  /** The disciplines with at least one mark, counted or not. */
  disciplines: readonly MarkDiscipline[];
}) {
  const selectId = useId();
  const [chosen, setChosen] = useState('');
  const disciplineId = disciplines.some((d) => d.id === chosen) ? chosen : disciplines[0]?.id;
  const history = useQuery({
    ...getApiAthletesByIdMarksOptions({
      path: { id: athleteId },
      query: { disciplineId, origin },
    }),
    enabled: disciplineId !== undefined,
    retry: false,
  });

  if (disciplineId === undefined) {
    return <p className="text-sm text-muted-foreground">Nenhuma marca registrada ainda.</p>;
  }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-1">
        <Label htmlFor={selectId}>Prova do histórico</Label>
        <Select id={selectId} value={disciplineId} onChange={(e) => setChosen(e.target.value)}>
          {disciplines.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
      </div>
      {history.isPending ? (
        <TabLoading />
      ) : history.isError ? (
        <TabError
          error={history.error}
          message={HISTORY_ERROR}
          onRetry={() => void history.refetch()}
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {history.data.marks.map((entry) => (
            <HistoryEntry key={entryKey(entry)} athleteId={athleteId} entry={entry} />
          ))}
        </ul>
      )}
    </div>
  );
}
