import {
  getApiCatalogsDisciplinesOptions,
  getApiCatalogsDisciplinesProgrammeOptions,
  putApiParticipationsByIdDisciplinesMutation,
} from '@escolinha/api-client';
import { participationWarningLabels, SEXES } from '@escolinha/shared';
import { useMutation, useQueries, useQuery } from '@tanstack/react-query';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DialogActions, FormError, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import type { StaffEvent } from './event-details';
import { useInvalidateParticipants } from './event-queries';
import { ACTION_ERROR, eventErrorMessage } from './labels';
import type { ParticipantRow } from './pending';

interface Option {
  id: string;
  name: string;
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * The CBAt programme of the event's categories (M7-D15), only a suggestion: it never limits what
 * may be chosen. It follows the athlete's sex (M7-D9); with none recorded, both are asked.
 */
function useSuggested(
  categoryIds: readonly string[],
  athleteSex: ParticipantRow['sex'],
): ReadonlySet<string> {
  const sexes = athleteSex ? [athleteSex] : SEXES;
  const programmes = useQueries({
    queries: categoryIds.flatMap((categoryId) =>
      sexes.map((sex) => ({
        ...getApiCatalogsDisciplinesProgrammeOptions({ query: { categoryId, sex } }),
        retry: false,
      })),
    ),
  });
  return new Set(programmes.flatMap((query) => (query.data ?? []).map((d) => d.id)));
}

/** Replaces the disciplines of a participation (M7-D9). Warnings never block. */
export function DisciplinesDialog({
  event,
  row,
  onClose,
}: {
  event: StaffEvent;
  row: ParticipantRow;
  onClose: () => void;
}) {
  const searchId = useId();
  const invalidate = useInvalidateParticipants();
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<readonly string[]>(() => row.disciplines.map((d) => d.id));
  const catalog = useQuery({ ...getApiCatalogsDisciplinesOptions(), retry: false });
  const suggested = useSuggested(event.categoryIds, row.sex);
  const save = useMutation({
    ...putApiParticipationsByIdDisciplinesMutation(),
    onSettled: invalidate,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate(
      { path: { id: row.participationId }, body: { disciplineIds: [...chosen] } },
      {
        onSuccess: (saved) => {
          if (saved.warnings.length === 0) onClose();
        },
      },
    );
  }

  function group(title: string, options: readonly Option[]) {
    if (options.length === 0) return null;
    return (
      <fieldset className="flex min-w-0 flex-col">
        <legend className="text-sm font-semibold">{title}</legend>
        {options.map((option) => (
          <label key={option.id} className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              className="size-5 shrink-0 accent-primary"
              checked={chosen.includes(option.id)}
              onChange={(change) =>
                setChosen(
                  change.target.checked
                    ? [...chosen, option.id]
                    : chosen.filter((id) => id !== option.id),
                )
              }
            />
            <span className="min-w-0 break-words">{option.name}</span>
          </label>
        ))}
      </fieldset>
    );
  }

  let body: ReactNode;
  if (save.data && save.data.warnings.length > 0) {
    body = (
      <div className="flex flex-col gap-4">
        <p role="status" className="font-medium">
          Provas salvas.
        </p>
        {save.data.warnings.map((warning) => (
          <p key={warning} className="text-sm font-medium text-danger">
            {participationWarningLabels[warning]}
          </p>
        ))}
        <Button type="button" onClick={onClose}>
          Concluir
        </Button>
      </div>
    );
  } else if (catalog.isError) {
    body = (
      <RetryNote
        message="Não foi possível carregar as provas."
        onRetry={() => void catalog.refetch()}
      />
    );
  } else if (catalog.isPending) {
    body = <LoadingNote />;
  } else {
    // A deactivated discipline already set stays listed, so it is kept or taken off on purpose.
    const listed = new Set(catalog.data.map((discipline) => discipline.id));
    const options: Option[] = [
      ...row.disciplines.filter((discipline) => !listed.has(discipline.id)),
      ...catalog.data,
    ];
    const term = fold(search.trim());
    const found = options.filter((option) => fold(option.name).includes(term));
    body = (
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor={searchId}>Buscar prova</Label>
          <Input
            id={searchId}
            type="search"
            autoComplete="off"
            value={search}
            onChange={(change) => setSearch(change.target.value)}
          />
        </div>
        {found.length === 0 && (
          <p className="text-sm text-muted-foreground">Nenhuma prova encontrada.</p>
        )}
        {group(
          'Sugeridas para as categorias do evento',
          found.filter((option) => suggested.has(option.id)),
        )}
        {group(
          suggested.size > 0 ? 'Outras provas' : 'Provas',
          found.filter((option) => !suggested.has(option.id)),
        )}
        {save.isError && <FormError>{eventErrorMessage(save.error, ACTION_ERROR)}</FormError>}
        <DialogActions
          submitLabel="Salvar"
          pendingLabel="Salvando…"
          pending={save.isPending}
          onCancel={onClose}
        />
      </form>
    );
  }

  return (
    <Dialog title={`Provas de ${row.name}`} onClose={onClose}>
      {body}
    </Dialog>
  );
}
