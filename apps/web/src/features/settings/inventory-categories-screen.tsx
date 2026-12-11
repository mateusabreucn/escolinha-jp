import {
  getApiCatalogsInventoryCategoriesOptions,
  patchApiCatalogsInventoryCategoriesByIdMutation,
  postApiCatalogsInventoryCategoriesByIdDeactivateMutation,
  postApiCatalogsInventoryCategoriesByIdReactivateMutation,
  postApiCatalogsInventoryCategoriesMutation,
  type CatalogInventoryCategory,
} from '@escolinha/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { messageForError } from '@/features/auth/api-error';
import { CatalogScreen } from './catalog-screen';
import { Field, FormDialog, parseOptionalInt } from './form-parts';
import { CATALOG_ERROR_CODES, GENERIC_CATALOG_ERROR } from './labels';
import { StatusDialog } from './status-dialog';
import { useInvalidateCatalogs } from './use-invalidate-catalogs';

function InventoryCategoryForm({
  item,
  onClose,
}: {
  item: CatalogInventoryCategory | null;
  onClose: () => void;
}) {
  const invalidate = useInvalidateCatalogs();
  const [name, setName] = useState(item?.name ?? '');
  const [sortOrder, setSortOrder] = useState(item?.sortOrder.toString() ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const create = useMutation(postApiCatalogsInventoryCategoriesMutation());
  const update = useMutation(patchApiCatalogsInventoryCategoriesByIdMutation());
  const failure = create.error ?? update.error;
  const done = {
    onSuccess: async () => {
      await invalidate();
      onClose();
    },
  };

  function submit() {
    const trimmed = name.trim();
    const order = parseOptionalInt(sortOrder);
    if (trimmed === '') return setProblem('Informe o nome.');
    if (Number.isNaN(order) || (order ?? 0) > 10_000) {
      return setProblem('Informe a ordem com um número inteiro.');
    }
    setProblem(null);
    create.reset();
    update.reset();
    if (!item) {
      create.mutate({ body: { name: trimmed, ...(order !== null && { sortOrder: order }) } }, done);
      return;
    }
    const body: { name?: string; sortOrder?: number } = {};
    if (trimmed !== item.name) body.name = trimmed;
    if (order !== null && order !== item.sortOrder) body.sortOrder = order;
    if (Object.keys(body).length === 0) return onClose();
    update.mutate({ path: { id: item.id }, body }, done);
  }

  return (
    <FormDialog
      title={item ? 'Editar categoria de estoque' : 'Nova categoria de estoque'}
      message={
        problem ??
        (failure ? messageForError(failure, CATALOG_ERROR_CODES, GENERIC_CATALOG_ERROR) : null)
      }
      pending={create.isPending || update.isPending}
      onSubmit={submit}
      onClose={onClose}
    >
      <Field label="Nome" id="inventory-category-name">
        <Input
          id="inventory-category-name"
          autoComplete="off"
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field
        label="Ordem"
        id="inventory-category-order"
        hint={item ? undefined : 'Em branco: vai para o fim da lista.'}
      >
        <Input
          id="inventory-category-order"
          type="number"
          inputMode="numeric"
          min={0}
          aria-describedby={item ? undefined : 'inventory-category-order-hint'}
          value={sortOrder}
          onChange={(event) => setSortOrder(event.target.value)}
        />
      </Field>
    </FormDialog>
  );
}

export function InventoryCategoriesScreen() {
  const list = useQuery({
    ...getApiCatalogsInventoryCategoriesOptions({ query: { includeInactive: 'true' } }),
    retry: false,
  });
  const deactivate = useMutation(postApiCatalogsInventoryCategoriesByIdDeactivateMutation());
  const reactivate = useMutation(postApiCatalogsInventoryCategoriesByIdReactivateMutation());

  return (
    <CatalogScreen<CatalogInventoryCategory>
      title="Categorias de estoque"
      newLabel="Nova categoria de estoque"
      emptyText="Nenhuma categoria de estoque cadastrada."
      errorText="Não foi possível carregar as categorias de estoque."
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
          rows: [...visible]
            .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'pt-BR'))
            .map((item) => ({ item })),
        },
      ]}
      columns={[]}
      renderForm={({ item, onClose }) => <InventoryCategoryForm item={item} onClose={onClose} />}
      renderStatus={({ item, status, onClose }) => (
        <StatusDialog
          kind={status}
          name={item.name}
          onClose={onClose}
          run={() =>
            status === 'deactivate'
              ? deactivate.mutateAsync({ path: { id: item.id } })
              : reactivate.mutateAsync({ path: { id: item.id } })
          }
        />
      )}
    />
  );
}
