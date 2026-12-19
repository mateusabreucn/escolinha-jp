import {
  getApiCatalogsCategoriesOptions,
  patchApiCatalogsCategoriesByIdMutation,
  postApiCatalogsCategoriesByIdDeactivateMutation,
  postApiCatalogsCategoriesByIdReactivateMutation,
  postApiCatalogsCategoriesMutation,
  type CatalogCategory,
} from '@escolinha/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { messageForError } from '@/features/auth/api-error';
import { affectedAthletesOf } from './affected-athletes';
import { CatalogScreen } from './catalog-screen';
import { Field, FormDialog, FormError, parseOptionalInt } from './form-parts';
import { CATALOG_ERROR_CODES, GENERIC_CATALOG_ERROR, ageRangeLabel } from './labels';
import { StatusDialog } from './status-dialog';
import { useInvalidateCatalogs } from './use-invalidate-catalogs';

type Body = { name?: string; ageMin?: number | null; ageMax?: number | null; position?: number };

function athletesChangeCategory(count: number): string {
  return count === 1
    ? '1 atleta ativo mudará de categoria.'
    : `${count} atletas ativos mudarão de categoria.`;
}

function CategoryForm({ item, onClose }: { item: CatalogCategory | null; onClose: () => void }) {
  const invalidate = useInvalidateCatalogs();
  const [name, setName] = useState(item?.name ?? '');
  const [ageMin, setAgeMin] = useState(item?.ageMin?.toString() ?? '');
  const [ageMax, setAgeMax] = useState(item?.ageMax?.toString() ?? '');
  const [position, setPosition] = useState(item?.position.toString() ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{ count: number; body: Body } | null>(null);

  const create = useMutation(postApiCatalogsCategoriesMutation());
  const update = useMutation(patchApiCatalogsCategoriesByIdMutation());
  const pending = create.isPending || update.isPending;

  function handlers(body: Body, confirm: boolean) {
    setError(null);
    return {
      onSuccess: async () => {
        await invalidate();
        onClose();
      },
      onError: (caught: unknown) => {
        const count = affectedAthletesOf(caught);
        if (count !== null && !confirm) {
          setConfirmation({ count, body });
          return;
        }
        setConfirmation(null);
        setError(messageForError(caught, CATALOG_ERROR_CODES, GENERIC_CATALOG_ERROR));
      },
    };
  }

  /** Saves the changed fields of an existing category; `confirm` is true only on the second step. */
  function saveChanges(current: CatalogCategory, body: Body, confirm: boolean) {
    update.mutate(
      { path: { id: current.id }, body: confirm ? { ...body, confirm: true } : body },
      handlers(body, confirm),
    );
  }

  function submit() {
    const trimmed = name.trim();
    const min = parseOptionalInt(ageMin);
    const max = parseOptionalInt(ageMax);
    const order = parseOptionalInt(position);
    if (trimmed === '') return setProblem('Informe o nome.');
    if (Number.isNaN(min) || Number.isNaN(max) || (min ?? 0) > 120 || (max ?? 0) > 120) {
      return setProblem('Informe as idades em anos, de 0 a 120.');
    }
    if (min !== null && max !== null && min > max) {
      return setProblem('A idade mínima não pode ser maior que a idade máxima.');
    }
    if (Number.isNaN(order) || (order ?? 0) > 10_000) {
      return setProblem('Informe a ordem com um número inteiro.');
    }
    setProblem(null);
    if (!item) {
      const body: Body = {};
      if (min !== null) body.ageMin = min;
      if (max !== null) body.ageMax = max;
      if (order !== null) body.position = order;
      create.mutate({ body: { name: trimmed, ...body } }, handlers(body, false));
      return;
    }
    const body: Body = {};
    if (trimmed !== item.name) body.name = trimmed;
    if (min !== item.ageMin) body.ageMin = min;
    if (max !== item.ageMax) body.ageMax = max;
    if (order !== null && order !== item.position) body.position = order;
    if (Object.keys(body).length === 0) return onClose();
    saveChanges(item, body, false);
  }

  return (
    <>
      <FormDialog
        title={item ? 'Editar categoria' : 'Nova categoria'}
        message={problem ?? error}
        pending={pending}
        onSubmit={submit}
        onClose={onClose}
      >
        <Field label="Nome" id="category-name">
          <Input
            id="category-name"
            autoComplete="off"
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Idade mínima" id="category-min" hint="Em branco: sem limite.">
            <Input
              id="category-min"
              type="number"
              inputMode="numeric"
              min={0}
              max={120}
              aria-describedby="category-min-hint"
              value={ageMin}
              onChange={(event) => setAgeMin(event.target.value)}
            />
          </Field>
          <Field label="Idade máxima" id="category-max" hint="Em branco: sem limite.">
            <Input
              id="category-max"
              type="number"
              inputMode="numeric"
              min={0}
              max={120}
              aria-describedby="category-max-hint"
              value={ageMax}
              onChange={(event) => setAgeMax(event.target.value)}
            />
          </Field>
        </div>
        <Field
          label="Ordem"
          id="category-position"
          hint={item ? undefined : 'Em branco: vai para o fim da lista.'}
        >
          <Input
            id="category-position"
            type="number"
            inputMode="numeric"
            min={0}
            aria-describedby={item ? undefined : 'category-position-hint'}
            value={position}
            onChange={(event) => setPosition(event.target.value)}
          />
        </Field>
      </FormDialog>
      {confirmation && (
        <Dialog role="alertdialog" title="Confirmar mudança" onClose={() => setConfirmation(null)}>
          <div className="flex flex-col gap-4">
            <p className="text-sm">
              {athletesChangeCategory(confirmation.count)} Deseja salvar mesmo assim?
            </p>
            {error && <FormError>{error}</FormError>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="secondary" onClick={() => setConfirmation(null)}>
                Voltar
              </Button>
              <Button
                type="button"
                disabled={pending}
                onClick={() => item && saveChanges(item, confirmation.body, true)}
              >
                {pending ? 'Enviando…' : 'Confirmar e salvar'}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}

export function CategoriesScreen() {
  const list = useQuery({
    ...getApiCatalogsCategoriesOptions({ query: { includeInactive: 'true' } }),
    retry: false,
  });
  const deactivate = useMutation(postApiCatalogsCategoriesByIdDeactivateMutation());
  const reactivate = useMutation(postApiCatalogsCategoriesByIdReactivateMutation());

  return (
    <CatalogScreen<CatalogCategory>
      title="Categorias"
      newLabel="Nova categoria"
      emptyText="Nenhuma categoria cadastrada."
      errorText="Não foi possível carregar as categorias."
      state={{
        isPending: list.isPending,
        isError: list.isError,
        error: list.error,
        refetch: () => void list.refetch(),
      }}
      items={list.data}
      toSections={(visible) => [
        {
          id: 'all',
          rows: [...visible].sort((a, b) => a.position - b.position).map((item) => ({ item })),
        },
      ]}
      columns={[{ header: 'Faixa de idade', cell: (c) => ageRangeLabel(c.ageMin, c.ageMax) }]}
      renderForm={({ item, onClose }) => <CategoryForm item={item} onClose={onClose} />}
      renderStatus={({ item, status, onClose }) => (
        <StatusDialog
          kind={status}
          name={item.name}
          onClose={onClose}
          run={(confirm) =>
            status === 'deactivate'
              ? deactivate.mutateAsync({
                  path: { id: item.id },
                  body: confirm ? { confirm: true } : {},
                })
              : reactivate.mutateAsync({ path: { id: item.id } })
          }
        />
      )}
    />
  );
}
