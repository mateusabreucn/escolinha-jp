import { getApiAthletesPickerOptions, type AthletePickerItem } from '@escolinha/api-client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { FormField } from './form-parts';
import { useDebounced } from './use-debounced';

const PAGE_SIZE = 20;

export interface PickedAthlete {
  id: string;
  fullName: string;
}

function meta(athlete: AthletePickerItem): string {
  return [athlete.category?.name, athlete.technicalLevel?.name].filter(Boolean).join(' · ');
}

/**
 * One athlete for an individual training, searched by name in `GET /athletes/picker` (M5-D2),
 * which lists active and on-leave athletes without contact data. The choice survives a new search.
 */
export function AthleteTargetPicker({
  selected,
  error,
  onSelect,
}: {
  selected: PickedAthlete | null;
  error?: string | undefined;
  onSelect: (athlete: PickedAthlete) => void;
}) {
  const id = useId();
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim(), 300);
  const picker = useQuery({
    ...getApiAthletesPickerOptions({
      query: { page: 1, pageSize: PAGE_SIZE, ...(term !== '' && { search: term }) },
    }),
    placeholderData: keepPreviousData,
    retry: false,
  });

  let list: ReactNode;
  if (picker.isError) {
    list = (
      <RetryNote
        message="Não foi possível carregar os atletas."
        onRetry={() => void picker.refetch()}
      />
    );
  } else if (picker.isPending) {
    list = <LoadingNote />;
  } else if (picker.data.athletes.length === 0) {
    list = <p className="text-sm text-muted-foreground">Nenhum atleta encontrado.</p>;
  } else {
    list = (
      <>
        <ul
          aria-label="Atletas"
          className="flex max-h-56 flex-col overflow-y-auto rounded-md border border-border px-3"
        >
          {picker.data.athletes.map((athlete) => (
            <li key={athlete.id}>
              <label className="flex min-h-11 items-center gap-3 py-1">
                <input
                  type="radio"
                  name={`${id}-athlete`}
                  className="size-5 shrink-0 accent-primary"
                  checked={selected?.id === athlete.id}
                  onChange={() => onSelect({ id: athlete.id, fullName: athlete.fullName })}
                />
                <span className="flex min-w-0 flex-col">
                  <span className="break-words font-medium">{athlete.fullName}</span>
                  <span className="text-sm text-muted-foreground">{meta(athlete)}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        {picker.data.total > picker.data.athletes.length && (
          <p className="text-sm text-muted-foreground">
            Mostrando os primeiros {picker.data.athletes.length}. Busque pelo nome para ver outros.
          </p>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <FormField id={`${id}-search`} label="Buscar atleta por nome" error={error}>
        {(describedBy) => (
          <Input
            id={`${id}-search`}
            type="search"
            autoComplete="off"
            maxLength={120}
            aria-describedby={describedBy}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onClear={() => setSearch('')}
          />
        )}
      </FormField>
      {selected && <p className="text-sm font-medium">Selecionado: {selected.fullName}</p>}
      {list}
    </div>
  );
}
