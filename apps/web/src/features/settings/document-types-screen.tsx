import {
  getApiCatalogsDocumentTypesOptions,
  patchApiCatalogsDocumentTypesByIdMutation,
  postApiCatalogsDocumentTypesByIdDeactivateMutation,
  postApiCatalogsDocumentTypesByIdReactivateMutation,
  postApiCatalogsDocumentTypesMutation,
  type CatalogDocumentType,
} from '@escolinha/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { messageForError } from '@/features/auth/api-error';
import { CatalogScreen } from './catalog-screen';
import { Field, FormDialog, Select, parseOptionalInt } from './form-parts';
import {
  CATALOG_ERROR_CODES,
  GENERIC_CATALOG_ERROR,
  REQUIREMENTS,
  requirementLabels,
} from './labels';
import { StatusDialog } from './status-dialog';
import { useInvalidateCatalogs } from './use-invalidate-catalogs';

function DocumentTypeForm({
  item,
  onClose,
}: {
  item: CatalogDocumentType | null;
  onClose: () => void;
}) {
  const invalidate = useInvalidateCatalogs();
  const [name, setName] = useState(item?.name ?? '');
  const [requirement, setRequirement] = useState<CatalogDocumentType['requirement']>(
    item?.requirement ?? 'enrollment',
  );
  const [minorsOnly, setMinorsOnly] = useState(item?.minorsOnly ?? false);
  const [validity, setValidity] = useState(item?.validityMonths?.toString() ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const create = useMutation(postApiCatalogsDocumentTypesMutation());
  const update = useMutation(patchApiCatalogsDocumentTypesByIdMutation());
  const failure = create.error ?? update.error;
  const done = {
    onSuccess: async () => {
      await invalidate();
      onClose();
    },
  };

  function submit() {
    const trimmed = name.trim();
    const months = parseOptionalInt(validity);
    if (trimmed === '') return setProblem('Informe o nome.');
    if (Number.isNaN(months) || (months !== null && (months < 1 || months > 1200))) {
      return setProblem('Informe a validade em meses, com um número inteiro maior que zero.');
    }
    setProblem(null);
    create.reset();
    update.reset();
    if (!item) {
      create.mutate(
        {
          body: {
            name: trimmed,
            requirement,
            minorsOnly,
            ...(months !== null && { validityMonths: months }),
          },
        },
        done,
      );
      return;
    }
    const body: {
      name?: string;
      requirement?: CatalogDocumentType['requirement'];
      minorsOnly?: boolean;
      validityMonths?: number | null;
    } = {};
    if (trimmed !== item.name) body.name = trimmed;
    if (requirement !== item.requirement) body.requirement = requirement;
    if (minorsOnly !== item.minorsOnly) body.minorsOnly = minorsOnly;
    if (months !== item.validityMonths) body.validityMonths = months;
    if (Object.keys(body).length === 0) return onClose();
    update.mutate({ path: { id: item.id }, body }, done);
  }

  return (
    <FormDialog
      title={item ? 'Editar tipo de documento' : 'Novo tipo de documento'}
      message={
        problem ??
        (failure ? messageForError(failure, CATALOG_ERROR_CODES, GENERIC_CATALOG_ERROR) : null)
      }
      pending={create.isPending || update.isPending}
      onSubmit={submit}
      onClose={onClose}
    >
      <Field label="Nome" id="document-name">
        <Input
          id="document-name"
          autoComplete="off"
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field label="Quando é exigido" id="document-requirement">
        <Select
          id="document-requirement"
          value={requirement}
          onChange={(event) =>
            setRequirement(event.target.value as CatalogDocumentType['requirement'])
          }
        >
          {REQUIREMENTS.map((value) => (
            <option key={value} value={value}>
              {requirementLabels[value]}
            </option>
          ))}
        </Select>
      </Field>
      <label className="flex min-h-11 items-center gap-3 text-base">
        <input
          type="checkbox"
          className="size-5 accent-primary"
          checked={minorsOnly}
          onChange={(event) => setMinorsOnly(event.target.checked)}
        />
        Só para menores de 18 anos
      </label>
      <Field
        label="Validade em meses"
        id="document-validity"
        hint="Em branco: o documento não vence."
      >
        <Input
          id="document-validity"
          type="number"
          inputMode="numeric"
          min={1}
          aria-describedby="document-validity-hint"
          value={validity}
          onChange={(event) => setValidity(event.target.value)}
        />
      </Field>
    </FormDialog>
  );
}

export function DocumentTypesScreen() {
  const list = useQuery({
    ...getApiCatalogsDocumentTypesOptions({ query: { includeInactive: 'true' } }),
    retry: false,
  });
  const deactivate = useMutation(postApiCatalogsDocumentTypesByIdDeactivateMutation());
  const reactivate = useMutation(postApiCatalogsDocumentTypesByIdReactivateMutation());

  return (
    <CatalogScreen<CatalogDocumentType>
      title="Tipos de documento"
      newLabel="Novo tipo de documento"
      emptyText="Nenhum tipo de documento cadastrado."
      errorText="Não foi possível carregar os tipos de documento."
      state={{
        isPending: list.isPending,
        isError: list.isError,
        error: list.error,
        refetch: () => void list.refetch(),
      }}
      items={list.data}
      toSections={(visible) => [{ id: 'all', rows: visible.map((item) => ({ item })) }]}
      columns={[
        { header: 'Exigido', cell: (d) => requirementLabels[d.requirement] },
        {
          header: 'Público',
          cell: (d) => (d.minorsOnly ? 'Só menores de 18 anos' : 'Todas as idades'),
        },
        {
          header: 'Validade',
          cell: (d) => (d.validityMonths === null ? 'Não vence' : `Vale ${d.validityMonths} meses`),
        },
      ]}
      renderForm={({ item, onClose }) => <DocumentTypeForm item={item} onClose={onClose} />}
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
