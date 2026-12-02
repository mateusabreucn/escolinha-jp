import {
  patchApiGroupsByIdMutation,
  postApiGroupsMutation,
  type Group,
} from '@escolinha/api-client';
import { GROUP_COLORS } from '@escolinha/design-tokens/group-colors';
import { useMutation } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { groupErrorMessage } from './labels';
import { modalityOptions, useGroupCatalogs, useInvalidateGroups } from './use-groups';
import { DialogActions, FormError, GroupSwatch, LoadingNote, RetryNote } from './ui-parts';

const NO_COLOR = '';

/** The catalog rows plus the group's current choice, which may have been deactivated since. */
function withCurrent<T extends { id: string; name: string }>(
  rows: readonly T[],
  current: { id: string; name: string } | null | undefined,
): { id: string; name: string }[] {
  const options = rows.map(({ id, name }) => ({ id, name }));
  return current && !options.some((option) => option.id === current.id)
    ? [...options, current]
    : options;
}

/** Create a group, or edit one (`group` given). The same fields on both, as in the API. */
export function GroupFormDialog({
  group,
  onClose,
  onSaved,
}: {
  group?: Group;
  onClose: () => void;
  onSaved?: (saved: Group) => void;
}) {
  const nameId = useId();
  const catalogs = useGroupCatalogs();
  const invalidate = useInvalidateGroups();
  const [name, setName] = useState(group?.name ?? '');
  const [color, setColor] = useState(group?.color ?? NO_COLOR);
  const [levelId, setLevelId] = useState(group?.recommendedLevel?.id ?? '');
  const [categoryId, setCategoryId] = useState(group?.recommendedCategory?.id ?? '');
  const [modalityIds, setModalityIds] = useState<string[]>(
    group?.modalities.map((m) => m.id) ?? [],
  );
  const [problem, setProblem] = useState<string | null>(null);

  // On the hook and not on `mutate`: this runs even when the dialog was closed while saving.
  const refresh = { onSuccess: () => void invalidate() };
  const create = useMutation({ ...postApiGroupsMutation(), ...refresh });
  const update = useMutation({ ...patchApiGroupsByIdMutation(), ...refresh });
  const mutation = group ? update : create;

  const colorKnown = color === NO_COLOR || GROUP_COLORS.some(({ value }) => value === color);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    mutation.reset();
    const trimmed = name.trim();
    if (trimmed === '') return setProblem('Informe o nome do grupo.');
    setProblem(null);
    const body = {
      name: trimmed,
      color: color === NO_COLOR ? null : color,
      recommendedLevelId: levelId === '' ? null : levelId,
      recommendedCategoryId: categoryId === '' ? null : categoryId,
      modalityIds,
    };
    // Skipped for a closed dialog: opening the saved group belongs to it.
    const onSuccess = (saved: Group) => {
      onSaved?.(saved);
      onClose();
    };
    if (group) update.mutate({ path: { id: group.id }, body }, { onSuccess });
    else create.mutate({ body }, { onSuccess });
  }

  const message = problem ?? (mutation.isError ? groupErrorMessage(mutation.error) : null);
  const levelOptions = withCurrent(catalogs.levels, group?.recommendedLevel);
  const categoryOptions = withCurrent(catalogs.categories, group?.recommendedCategory);
  const modalityChoices = modalityOptions(catalogs.modalities);
  for (const current of group?.modalities ?? []) {
    if (!modalityChoices.some((choice) => choice.id === current.id)) {
      modalityChoices.push({ id: current.id, label: current.name });
    }
  }

  return (
    <Dialog title={group ? 'Editar grupo' : 'Novo grupo'} onClose={onClose}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor={nameId}>Nome do grupo</Label>
          <Input
            id={nameId}
            autoComplete="off"
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>

        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-medium">Cor</legend>
          <div className="grid grid-cols-1 sm:grid-cols-2">
            {[{ value: NO_COLOR, label: 'Sem cor' }, ...GROUP_COLORS].map((option) => (
              <label key={option.value} className="flex min-h-11 items-center gap-3 text-base">
                <input
                  type="radio"
                  name="group-color"
                  className="size-5 accent-primary"
                  checked={color === option.value}
                  onChange={() => setColor(option.value)}
                />
                <GroupSwatch color={option.value === NO_COLOR ? null : option.value} />
                {option.label}
              </label>
            ))}
            {!colorKnown && (
              <label className="flex min-h-11 items-center gap-3 text-base">
                <input
                  type="radio"
                  name="group-color"
                  className="size-5 accent-primary"
                  checked
                  readOnly
                />
                <GroupSwatch color={color} />
                Cor atual
              </label>
            )}
          </div>
        </fieldset>

        {catalogs.failed ? (
          <RetryNote
            message="Não foi possível carregar as dicas de nível, categoria e modalidade."
            onRetry={() => void catalogs.refetch()}
          />
        ) : !catalogs.ready ? (
          <LoadingNote />
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              As dicas ajudam a sugerir atletas. Elas não impedem ninguém de entrar no grupo.
            </p>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${nameId}-level`}>Nível recomendado</Label>
              <Select
                id={`${nameId}-level`}
                value={levelId}
                onChange={(event) => setLevelId(event.target.value)}
              >
                <option value="">Nenhum</option>
                {levelOptions.map((level) => (
                  <option key={level.id} value={level.id}>
                    {level.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${nameId}-category`}>Categoria recomendada</Label>
              <Select
                id={`${nameId}-category`}
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
              >
                <option value="">Nenhuma</option>
                {categoryOptions.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            </div>
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-sm font-medium">Modalidades recomendadas</legend>
              {modalityChoices.map((choice) => (
                <label key={choice.id} className="flex min-h-11 items-center gap-3 text-base">
                  <input
                    type="checkbox"
                    className="size-5 accent-primary"
                    checked={modalityIds.includes(choice.id)}
                    onChange={(event) =>
                      setModalityIds(
                        event.target.checked
                          ? [...modalityIds, choice.id]
                          : modalityIds.filter((id) => id !== choice.id),
                      )
                    }
                  />
                  {choice.label}
                </label>
              ))}
            </fieldset>
          </>
        )}

        {message && <FormError>{message}</FormError>}
        <DialogActions
          submitLabel={group ? 'Salvar' : 'Criar grupo'}
          pendingLabel="Salvando…"
          pending={mutation.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
