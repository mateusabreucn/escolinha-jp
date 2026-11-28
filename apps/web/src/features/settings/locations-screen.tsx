import {
  getApiCatalogsLocationsOptions,
  patchApiCatalogsLocationsByIdMutation,
  postApiCatalogsLocationsByIdDeactivateMutation,
  postApiCatalogsLocationsByIdReactivateMutation,
  postApiCatalogsLocationsMutation,
  type CatalogLocation,
} from '@escolinha/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { messageForError } from '@/features/auth/api-error';
import { CatalogScreen } from './catalog-screen';
import { Field, FormDialog } from './form-parts';
import { CATALOG_ERROR_CODES, GENERIC_CATALOG_ERROR } from './labels';
import { StatusDialog } from './status-dialog';
import { useInvalidateCatalogs } from './use-invalidate-catalogs';

function LocationForm({ item, onClose }: { item: CatalogLocation | null; onClose: () => void }) {
  const invalidate = useInvalidateCatalogs();
  const [name, setName] = useState(item?.name ?? '');
  const [address, setAddress] = useState(item?.address ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const create = useMutation(postApiCatalogsLocationsMutation());
  const update = useMutation(patchApiCatalogsLocationsByIdMutation());
  const failure = create.error ?? update.error;
  const done = {
    onSuccess: async () => {
      await invalidate();
      onClose();
    },
  };

  function submit() {
    const trimmed = name.trim();
    const where = address.trim() === '' ? null : address.trim();
    if (trimmed === '') return setProblem('Informe o nome.');
    setProblem(null);
    create.reset();
    update.reset();
    if (!item) {
      create.mutate({ body: { name: trimmed, ...(where !== null && { address: where }) } }, done);
      return;
    }
    const body: { name?: string; address?: string | null } = {};
    if (trimmed !== item.name) body.name = trimmed;
    if (where !== item.address) body.address = where;
    if (Object.keys(body).length === 0) return onClose();
    update.mutate({ path: { id: item.id }, body }, done);
  }

  return (
    <FormDialog
      title={item ? 'Editar local' : 'Novo local'}
      message={
        problem ??
        (failure ? messageForError(failure, CATALOG_ERROR_CODES, GENERIC_CATALOG_ERROR) : null)
      }
      pending={create.isPending || update.isPending}
      onSubmit={submit}
      onClose={onClose}
    >
      <Field label="Nome" id="location-name">
        <Input
          id="location-name"
          autoComplete="off"
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field label="Endereço" id="location-address">
        <Input
          id="location-address"
          autoComplete="off"
          maxLength={300}
          value={address}
          onChange={(event) => setAddress(event.target.value)}
        />
      </Field>
    </FormDialog>
  );
}

export function LocationsScreen() {
  const list = useQuery({
    ...getApiCatalogsLocationsOptions({ query: { includeInactive: 'true' } }),
    retry: false,
  });
  const deactivate = useMutation(postApiCatalogsLocationsByIdDeactivateMutation());
  const reactivate = useMutation(postApiCatalogsLocationsByIdReactivateMutation());

  return (
    <CatalogScreen<CatalogLocation>
      title="Locais"
      newLabel="Novo local"
      emptyText="Nenhum local cadastrado."
      errorText="Não foi possível carregar os locais."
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
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
            .map((item) => ({ item })),
        },
      ]}
      columns={[{ header: 'Endereço', cell: (l) => l.address ?? 'Sem endereço' }]}
      renderForm={({ item, onClose }) => <LocationForm item={item} onClose={onClose} />}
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
