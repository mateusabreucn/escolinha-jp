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
import { Field, FormDialog, Select, parseOptionalInt } from './form-parts';
import {
  BETTER_DIRECTIONS,
  CATALOG_ERROR_CODES,
  GENERIC_CATALOG_ERROR,
  KINDS,
  MEASUREMENTS,
  betterLabels,
  disciplineOriginLabel,
  distanceLabel,
  kindLabels,
  measurementLabels,
} from './labels';
import { ProgrammeView } from './programme-view';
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
  const [kind, setKind] = useState<CatalogDiscipline['kind']>(item?.kind ?? 'individual');
  const [windMeasured, setWindMeasured] = useState(item?.windMeasured ?? false);
  const [distance, setDistance] = useState(
    item?.distanceM === null || !item ? '' : String(item.distanceM),
  );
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

  // The distance exists only for an individual discipline measured in time (flat runs); changing
  // either one clears it, so a stale value never travels with the new shape (M7-D15).
  const distanceApplies = kind === 'individual' && measurement === 'time';

  function submit() {
    const trimmed = name.trim();
    if (trimmed === '') return setProblem('Informe o nome.');
    if (modalityId === '') return setProblem('Escolha a modalidade.');
    const parsed = distanceApplies ? parseOptionalInt(distance) : null;
    if (parsed !== null && (Number.isNaN(parsed) || parsed < 1 || parsed > 1_000_000)) {
      return setProblem('Informe a distância em metros, um número inteiro maior que zero.');
    }
    setProblem(null);
    create.reset();
    update.reset();
    if (!item) {
      create.mutate(
        {
          body: {
            name: trimmed,
            modalityId,
            measurement,
            better,
            // Only what differs from the API's defaults goes.
            ...(kind !== 'individual' && { kind }),
            ...(windMeasured && { windMeasured }),
            ...(parsed !== null && { distanceM: parsed }),
          },
        },
        done,
      );
      return;
    }
    const body: Partial<
      Pick<
        CatalogDiscipline,
        'name' | 'modalityId' | 'measurement' | 'better' | 'kind' | 'windMeasured' | 'distanceM'
      >
    > = {};
    if (trimmed !== item.name) body.name = trimmed;
    if (modalityId !== item.modalityId) body.modalityId = modalityId;
    if (measurement !== item.measurement) body.measurement = measurement;
    if (better !== item.better) body.better = better;
    if (kind !== item.kind) body.kind = kind;
    if (windMeasured !== item.windMeasured) body.windMeasured = windMeasured;
    if (parsed !== item.distanceM) body.distanceM = parsed;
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
          onChange={(event) => {
            setMeasurement(event.target.value as CatalogDiscipline['measurement']);
            setDistance('');
          }}
        >
          {MEASUREMENTS.map((value) => (
            <option key={value} value={value}>
              {measurementLabels[value]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Tipo" id="discipline-kind">
        <Select
          id="discipline-kind"
          value={kind}
          onChange={(event) => {
            setKind(event.target.value as CatalogDiscipline['kind']);
            setDistance('');
          }}
        >
          {KINDS.map((value) => (
            <option key={value} value={value}>
              {kindLabels[value]}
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
      {distanceApplies && (
        <Field
          label="Distância (m)"
          id="discipline-distance"
          hint="Só para corridas rasas: serve para calcular a velocidade."
        >
          <Input
            id="discipline-distance"
            type="number"
            inputMode="numeric"
            min={1}
            aria-describedby="discipline-distance-hint"
            value={distance}
            onChange={(event) => setDistance(event.target.value)}
          />
        </Field>
      )}
      <label className="flex min-h-11 w-full cursor-pointer items-center gap-3 text-base">
        <input
          type="checkbox"
          className="size-5 accent-primary"
          checked={windMeasured}
          onChange={(event) => setWindMeasured(event.target.checked)}
        />
        Mede o vento
      </label>
      {item?.code && <p className="text-sm text-muted-foreground">Código: {item.code}</p>}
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
    <div className="flex flex-col gap-8">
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
          { header: 'Tipo', cell: (d) => kindLabels[d.kind] },
          {
            header: 'Distância',
            cell: (d) => (d.distanceM === null ? '—' : distanceLabel(d.distanceM)),
          },
          { header: 'Vento', cell: (d) => (d.windMeasured ? 'Mede o vento' : 'Sem vento') },
          { header: 'Origem', cell: (d) => disciplineOriginLabel(d) },
          { header: 'Código', cell: (d) => d.code ?? '—' },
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
      <ProgrammeView />
    </div>
  );
}
