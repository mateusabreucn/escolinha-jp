import {
  getApiCatalogsDisciplinesOptions,
  getApiCatalogsModalitiesOptions,
  patchApiCatalogsDisciplinesByIdMutation,
  postApiCatalogsDisciplinesByIdDeactivateMutation,
  postApiCatalogsDisciplinesByIdReactivateMutation,
  postApiCatalogsDisciplinesMutation,
  type CatalogDiscipline,
  type CatalogModality,
} from '@escolinha/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { messageForError } from '@/features/auth/api-error';
import type { Section } from './catalog-list';
import { CatalogScreen } from './catalog-screen';
import { Field, FormDialog, Select } from './form-parts';
import {
  BETTER_DIRECTIONS,
  CATALOG_ERROR_CODES,
  GENERIC_CATALOG_ERROR,
  MEASUREMENTS,
  betterLabels,
  measurementLabels,
} from './labels';
import { modalityPaths } from './modality-tree';
import { StatusDialog } from './status-dialog';
import { useInvalidateCatalogs } from './use-invalidate-catalogs';

function DisciplineForm({
  item,
  modalities,
  onClose,
}: {
  item: CatalogDiscipline | null;
  modalities: CatalogModality[];
  onClose: () => void;
}) {
  const invalidate = useInvalidateCatalogs();
  const [name, setName] = useState(item?.name ?? '');
  const [modalityId, setModalityId] = useState(item?.modalityId ?? '');
  const [measurement, setMeasurement] = useState<CatalogDiscipline['measurement']>(
    item?.measurement ?? 'time',
  );
  const [better, setBetter] = useState<CatalogDiscipline['better']>(item?.better ?? 'lower');
  const [problem, setProblem] = useState<string | null>(null);
  const create = useMutation(postApiCatalogsDisciplinesMutation());
  const update = useMutation(patchApiCatalogsDisciplinesByIdMutation());
  const failure = create.error ?? update.error;
  const done = {
    onSuccess: async () => {
      await invalidate();
      onClose();
    },
  };

  // Active modalities, plus the discipline's current one even if it was deactivated.
  const choices = modalityPaths(modalities.filter((m) => m.active || m.id === item?.modalityId));

  function submit() {
    const trimmed = name.trim();
    if (trimmed === '') return setProblem('Informe o nome.');
    if (modalityId === '') return setProblem('Escolha a modalidade.');
    setProblem(null);
    create.reset();
    update.reset();
    if (!item) {
      create.mutate({ body: { name: trimmed, modalityId, measurement, better } }, done);
      return;
    }
    const body: Partial<Pick<CatalogDiscipline, 'name' | 'modalityId' | 'measurement' | 'better'>> =
      {};
    if (trimmed !== item.name) body.name = trimmed;
    if (modalityId !== item.modalityId) body.modalityId = modalityId;
    if (measurement !== item.measurement) body.measurement = measurement;
    if (better !== item.better) body.better = better;
    if (Object.keys(body).length === 0) return onClose();
    update.mutate({ path: { id: item.id }, body }, done);
  }

  return (
    <FormDialog
      title={item ? 'Editar prova' : 'Nova prova'}
      message={
        problem ??
        (failure ? messageForError(failure, CATALOG_ERROR_CODES, GENERIC_CATALOG_ERROR) : null)
      }
      pending={create.isPending || update.isPending}
      onSubmit={submit}
      onClose={onClose}
    >
      <Field label="Nome" id="discipline-name">
        <Input
          id="discipline-name"
          autoComplete="off"
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field label="Modalidade" id="discipline-modality">
        <Select
          id="discipline-modality"
          value={modalityId}
          onChange={(event) => setModalityId(event.target.value)}
        >
          <option value="">Escolha uma modalidade</option>
          {choices.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.path}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Medida" id="discipline-measurement">
        <Select
          id="discipline-measurement"
          value={measurement}
          onChange={(event) =>
            setMeasurement(event.target.value as CatalogDiscipline['measurement'])
          }
        >
          {MEASUREMENTS.map((value) => (
            <option key={value} value={value}>
              {measurementLabels[value]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Melhor resultado" id="discipline-better">
        <Select
          id="discipline-better"
          value={better}
          onChange={(event) => setBetter(event.target.value as CatalogDiscipline['better'])}
        >
          {BETTER_DIRECTIONS.map((value) => (
            <option key={value} value={value}>
              {betterLabels[value]}
            </option>
          ))}
        </Select>
      </Field>
    </FormDialog>
  );
}

export function DisciplinesScreen() {
  const list = useQuery({
    ...getApiCatalogsDisciplinesOptions({ query: { includeInactive: 'true' } }),
    retry: false,
  });
  const modalities = useQuery({
    ...getApiCatalogsModalitiesOptions({ query: { includeInactive: 'true' } }),
    retry: false,
  });
  const deactivate = useMutation(postApiCatalogsDisciplinesByIdDeactivateMutation());
  const reactivate = useMutation(postApiCatalogsDisciplinesByIdReactivateMutation());

  function toSections(visible: CatalogDiscipline[]): Section<CatalogDiscipline>[] {
    const paths = modalityPaths(modalities.data ?? []);
    const known = new Set(paths.map((entry) => entry.id));
    const sections = paths.map(({ id, path }) => ({
      id,
      heading: path,
      rows: visible.filter((d) => d.modalityId === id).map((item) => ({ item })),
    }));
    const orphans = visible.filter((d) => !known.has(d.modalityId));
    if (orphans.length > 0) {
      sections.push({
        id: 'none',
        heading: 'Sem modalidade',
        rows: orphans.map((item) => ({ item })),
      });
    }
    return sections;
  }

  const failed = list.isError || modalities.isError;
  return (
    <CatalogScreen<CatalogDiscipline>
      title="Provas"
      newLabel="Nova prova"
      emptyText="Nenhuma prova cadastrada."
      errorText="Não foi possível carregar as provas."
      state={{
        isPending: list.isPending || modalities.isPending,
        isError: failed,
        error: list.error ?? modalities.error,
        refetch: () => {
          if (list.isError) void list.refetch();
          if (modalities.isError) void modalities.refetch();
        },
      }}
      items={list.data}
      toSections={toSections}
      columns={[
        { header: 'Medida', cell: (d) => measurementLabels[d.measurement] },
        { header: 'Melhor resultado', cell: (d) => betterLabels[d.better] },
      ]}
      renderForm={({ item, onClose }) => (
        <DisciplineForm item={item} modalities={modalities.data ?? []} onClose={onClose} />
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
