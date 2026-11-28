import {
  getApiCatalogsModalitiesOptions,
  patchApiCatalogsModalitiesByIdMutation,
  postApiCatalogsModalitiesByIdDeactivateMutation,
  postApiCatalogsModalitiesByIdReactivateMutation,
  postApiCatalogsModalitiesMutation,
  type CatalogModality,
} from '@escolinha/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { messageForError } from '@/features/auth/api-error';
import { CatalogScreen } from './catalog-screen';
import { Field, FormDialog, Select } from './form-parts';
import { CATALOG_ERROR_CODES, GENERIC_CATALOG_ERROR } from './labels';
import { buildModalityTree } from './modality-tree';
import { StatusDialog } from './status-dialog';
import { useInvalidateCatalogs } from './use-invalidate-catalogs';

function ModalityForm({
  item,
  modalities,
  onClose,
}: {
  item: CatalogModality | null;
  modalities: CatalogModality[];
  onClose: () => void;
}) {
  const invalidate = useInvalidateCatalogs();
  const [name, setName] = useState(item?.name ?? '');
  const [parentId, setParentId] = useState(item?.parentId ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const create = useMutation(postApiCatalogsModalitiesMutation());
  const update = useMutation(patchApiCatalogsModalitiesByIdMutation());
  const failure = create.error ?? update.error;
  const done = {
    onSuccess: async () => {
      await invalidate();
      onClose();
    },
  };

  const hasChildren = item !== null && modalities.some((m) => m.parentId === item.id);
  // Only main modalities can be a parent (two levels at most). The current parent stays listed
  // even when it was deactivated, so the select never shows a wrong value.
  const parents = modalities
    .filter(
      (m) => m.parentId === null && m.id !== item?.id && (m.active || m.id === item?.parentId),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  function submit() {
    const trimmed = name.trim();
    if (trimmed === '') return setProblem('Informe o nome.');
    setProblem(null);
    create.reset();
    update.reset();
    const parent = parentId === '' ? null : parentId;
    if (!item) {
      create.mutate({ body: { name: trimmed, parentId: parent } }, done);
      return;
    }
    const body: { name?: string; parentId?: string | null } = {};
    if (trimmed !== item.name) body.name = trimmed;
    if (parent !== item.parentId) body.parentId = parent;
    if (Object.keys(body).length === 0) return onClose();
    update.mutate({ path: { id: item.id }, body }, done);
  }

  return (
    <FormDialog
      title={item ? 'Editar modalidade' : 'Nova modalidade'}
      message={
        problem ??
        (failure ? messageForError(failure, CATALOG_ERROR_CODES, GENERIC_CATALOG_ERROR) : null)
      }
      pending={create.isPending || update.isPending}
      onSubmit={submit}
      onClose={onClose}
    >
      <Field label="Nome" id="modality-name">
        <Input
          id="modality-name"
          autoComplete="off"
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field
        label="Modalidade principal"
        id="modality-parent"
        hint={
          hasChildren
            ? 'Esta modalidade tem divisões e não pode ficar dentro de outra.'
            : 'Escolha uma para criar uma divisão dela, como Velocidade dentro de Corrida.'
        }
      >
        <Select
          id="modality-parent"
          aria-describedby="modality-parent-hint"
          disabled={hasChildren}
          value={parentId}
          onChange={(event) => setParentId(event.target.value)}
        >
          <option value="">Nenhuma (é uma modalidade principal)</option>
          {parents.map((parent) => (
            <option key={parent.id} value={parent.id}>
              {parent.name}
            </option>
          ))}
        </Select>
      </Field>
    </FormDialog>
  );
}

export function ModalitiesScreen() {
  const list = useQuery({
    ...getApiCatalogsModalitiesOptions({ query: { includeInactive: 'true' } }),
    retry: false,
  });
  const deactivate = useMutation(postApiCatalogsModalitiesByIdDeactivateMutation());
  const reactivate = useMutation(postApiCatalogsModalitiesByIdReactivateMutation());

  return (
    <CatalogScreen<CatalogModality>
      title="Modalidades"
      newLabel="Nova modalidade"
      emptyText="Nenhuma modalidade cadastrada."
      errorText="Não foi possível carregar as modalidades."
      state={{
        isPending: list.isPending,
        isError: list.isError,
        error: list.error,
        refetch: () => void list.refetch(),
      }}
      items={list.data}
      toSections={(visible) => [{ id: 'all', rows: buildModalityTree(visible) }]}
      columns={[]}
      renderForm={({ item, onClose }) => (
        <ModalityForm item={item} modalities={list.data ?? []} onClose={onClose} />
      )}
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
