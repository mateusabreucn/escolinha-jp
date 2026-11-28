import {
  getApiCatalogsTechnicalLevelsOptions,
  patchApiCatalogsTechnicalLevelsByIdMutation,
  postApiCatalogsTechnicalLevelsByIdDeactivateMutation,
  postApiCatalogsTechnicalLevelsByIdReactivateMutation,
  postApiCatalogsTechnicalLevelsMutation,
  type CatalogTechnicalLevel,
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

function LevelForm({ item, onClose }: { item: CatalogTechnicalLevel | null; onClose: () => void }) {
  const invalidate = useInvalidateCatalogs();
  const [name, setName] = useState(item?.name ?? '');
  const [position, setPosition] = useState(item?.position.toString() ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const create = useMutation(postApiCatalogsTechnicalLevelsMutation());
  const update = useMutation(patchApiCatalogsTechnicalLevelsByIdMutation());
  const failure = create.error ?? update.error;
  const done = {
    onSuccess: async () => {
      await invalidate();
      onClose();
    },
  };

  function submit() {
    const trimmed = name.trim();
    const order = parseOptionalInt(position);
    if (trimmed === '') return setProblem('Informe o nome.');
    if (Number.isNaN(order) || (order ?? 0) > 10_000) {
      return setProblem('Informe a ordem com um número inteiro.');
    }
    setProblem(null);
    create.reset();
    update.reset();
    if (!item) {
      create.mutate({ body: { name: trimmed, ...(order !== null && { position: order }) } }, done);
      return;
    }
    const body: { name?: string; position?: number } = {};
    if (trimmed !== item.name) body.name = trimmed;
    if (order !== null && order !== item.position) body.position = order;
    if (Object.keys(body).length === 0) return onClose();
    update.mutate({ path: { id: item.id }, body }, done);
  }

  return (
    <FormDialog
      title={item ? 'Editar nível técnico' : 'Novo nível técnico'}
      message={
        problem ??
        (failure ? messageForError(failure, CATALOG_ERROR_CODES, GENERIC_CATALOG_ERROR) : null)
      }
      pending={create.isPending || update.isPending}
      onSubmit={submit}
      onClose={onClose}
    >
      <Field label="Nome" id="level-name">
        <Input
          id="level-name"
          autoComplete="off"
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field
        label="Ordem"
        id="level-position"
        hint={item ? undefined : 'Em branco: vai para o fim da lista.'}
      >
        <Input
          id="level-position"
          type="number"
          inputMode="numeric"
          min={0}
          aria-describedby={item ? undefined : 'level-position-hint'}
          value={position}
          onChange={(event) => setPosition(event.target.value)}
        />
      </Field>
    </FormDialog>
  );
}

export function LevelsScreen() {
  const list = useQuery({
    ...getApiCatalogsTechnicalLevelsOptions({ query: { includeInactive: 'true' } }),
    retry: false,
  });
  const deactivate = useMutation(postApiCatalogsTechnicalLevelsByIdDeactivateMutation());
  const reactivate = useMutation(postApiCatalogsTechnicalLevelsByIdReactivateMutation());

  return (
    <CatalogScreen<CatalogTechnicalLevel>
      title="Níveis técnicos"
      newLabel="Novo nível técnico"
      emptyText="Nenhum nível técnico cadastrado."
      errorText="Não foi possível carregar os níveis técnicos."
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
      columns={[]}
      renderForm={({ item, onClose }) => <LevelForm item={item} onClose={onClose} />}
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
