import {
  getApiCatalogsDisciplinesOptions,
  putApiAthletesByIdRecordHighlightsMutation,
  type MarkDiscipline,
} from '@escolinha/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { DialogActions, FormError, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { markErrorMessage } from './labels';
import { useInvalidateMarks } from './mark-queries';

const MAX_HIGHLIGHTS = 8;
const SAVE_ERROR = 'Não foi possível salvar os destaques. Tente novamente.';

/** The disciplines highlighted on the profile, in order; none goes back to the default ones. */
export function HighlightsDialog({
  athleteId,
  current,
  onClose,
}: {
  athleteId: string;
  current: readonly MarkDiscipline[];
  onClose: () => void;
}) {
  const selectId = useId();
  const invalidate = useInvalidateMarks();
  const [chosen, setChosen] = useState(() => current.map(({ id, name }) => ({ id, name })));
  const catalog = useQuery({ ...getApiCatalogsDisciplinesOptions(), retry: false });
  const save = useMutation({
    ...putApiAthletesByIdRecordHighlightsMutation(),
    onSettled: invalidate,
  });

  const open = (catalog.data ?? []).filter(
    (d) => d.active && !chosen.some((own) => own.id === d.id),
  );

  function moveUp(index: number) {
    setChosen((now) => {
      const next = [...now];
      next.splice(index - 1, 2, now[index]!, now[index - 1]!);
      return next;
    });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const disciplineIds = chosen.map((d) => d.id);
    // Unchanged: saving would freeze the default ones as a choice.
    if (disciplineIds.join() === current.map((d) => d.id).join()) return onClose();
    save.mutate({ path: { id: athleteId }, body: { disciplineIds } }, { onSuccess: onClose });
  }

  return (
    <Dialog title="Escolher destaques" onClose={onClose}>
      {catalog.isError ? (
        <RetryNote
          message="Não foi possível carregar as provas."
          onRetry={() => void catalog.refetch()}
        />
      ) : catalog.isPending ? (
        <LoadingNote />
      ) : (
        <form onSubmit={submit} className="flex min-w-0 flex-col gap-4">
          {chosen.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sem escolha, aparecem as provas padrão.</p>
          ) : (
            <ol className="flex flex-col gap-2">
              {chosen.map((discipline, index) => (
                <li key={discipline.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 break-words">{discipline.name}</span>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={index === 0}
                    aria-label={`Subir ${discipline.name}`}
                    onClick={() => moveUp(index)}
                  >
                    ↑
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    aria-label={`Remover ${discipline.name}`}
                    onClick={() => setChosen((now) => now.filter((d) => d.id !== discipline.id))}
                  >
                    ✕
                  </Button>
                </li>
              ))}
            </ol>
          )}
          {chosen.length >= MAX_HIGHLIGHTS ? (
            <p className="text-sm text-muted-foreground">Você já escolheu 8 provas.</p>
          ) : (
            <div className="flex flex-col gap-1">
              <Label htmlFor={selectId}>Adicionar prova</Label>
              <Select
                id={selectId}
                value=""
                onChange={(e) => {
                  const found = open.find((d) => d.id === e.target.value);
                  if (found) setChosen((now) => [...now, { id: found.id, name: found.name }]);
                }}
              >
                <option value="">Escolha a prova</option>
                {open.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          {save.isError && <FormError>{markErrorMessage(save.error, SAVE_ERROR)}</FormError>}
          <DialogActions
            submitLabel="Salvar"
            pendingLabel="Salvando…"
            pending={save.isPending}
            onCancel={onClose}
          />
        </form>
      )}
    </Dialog>
  );
}
