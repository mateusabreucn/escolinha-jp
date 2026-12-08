import {
  getApiCatalogsDisciplinesOptions,
  patchApiPersonalMarksByIdMutation,
  postApiAthletesByIdPersonalMarksMutation,
  type PersonalMarkEntry,
} from '@escolinha/api-client';
import {
  can,
  COMPETITION_LEVELS,
  competitionLevelLabels,
  MARK_CONTEXTS,
  markContextLabels,
  TIMING_METHODS,
  timingMethodLabels,
  type Measurement,
} from '@escolinha/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { TEXTAREA_CLASS } from '@/features/athletes/tab-states';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { Field } from '@/features/events/result-field';
import { DialogActions, FormError, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { todayInBrazil } from '@/lib/format-day';
import { stateOptions } from '@/lib/states';
import { markErrorMessage, SAVE_ERROR } from './labels';
import { useInvalidateMarks } from './mark-queries';
import {
  createBody,
  draftOf,
  draftProblems,
  updateBody,
  type MarkDraft,
  type Problems,
} from './mark-values';

const markHints: Record<Measurement, string> = {
  time: 'Tempo, por exemplo 12"34 ou 1:05,30.',
  distance: 'Distância em metros, por exemplo 5,20.',
  height: 'Altura em metros, por exemplo 1,45.',
  points: 'Total de pontos, por exemplo 2350.',
};

/** A new personal mark of the athlete, or a change of `row` (M7-D19). */
export function MarkDialog({
  athleteId,
  row,
  onClose,
}: {
  athleteId: string;
  row: PersonalMarkEntry | null;
  onClose: () => void;
}) {
  const { actor } = useCurrentActor();
  const invalidate = useInvalidateMarks();
  const [draft, setDraft] = useState(() => draftOf(row));
  const [problems, setProblems] = useState<Problems>({});
  const catalog = useQuery({
    ...getApiCatalogsDisciplinesOptions(
      can(actor, 'catalogs.manage') ? { query: { includeInactive: 'true' } } : undefined,
    ),
    retry: false,
  });
  const create = useMutation({
    ...postApiAthletesByIdPersonalMarksMutation(),
    onSettled: invalidate,
  });
  const update = useMutation({ ...patchApiPersonalMarksByIdMutation(), onSettled: invalidate });
  const error = create.error ?? update.error;

  const set = (change: Partial<MarkDraft>) => setDraft((now) => ({ ...now, ...change }));

  // A deactivated discipline is offered only to the row that already has it.
  const choices = (catalog.data ?? [])
    .filter((d) => d.active || d.id === row?.discipline.id)
    .map(({ id, name, measurement, windMeasured }) => ({ id, name, measurement, windMeasured }));
  if (row && catalog.data && !choices.some((d) => d.id === row.discipline.id)) {
    // Who cannot read deactivated disciplines learns of the wind only from the row.
    choices.unshift({ ...row.discipline, windMeasured: row.wind !== null });
  }
  const discipline = choices.find((d) => d.id === draft.disciplineId) ?? null;

  function submit(e: FormEvent) {
    e.preventDefault();
    const found = draftProblems(draft);
    setProblems(found);
    if (Object.keys(found).length > 0 || !discipline) return;
    create.reset();
    update.reset();
    if (!row) {
      create.mutate(
        { path: { id: athleteId }, body: createBody(draft, discipline) },
        { onSuccess: onClose },
      );
      return;
    }
    const body = updateBody(row, draft, discipline);
    if (!body) return onClose();
    update.mutate({ path: { id: row.personalMarkId }, body }, { onSuccess: onClose });
  }

  const code = readApiError(error)?.code;
  const message = error ? markErrorMessage(error, SAVE_ERROR) : undefined;
  const showWind = discipline?.windMeasured ?? false;
  // The API's refusal of the mark or the wind is written under its field.
  const markError = code === 'invalid_mark' ? message : undefined;
  const windError = code === 'invalid_wind' && showWind ? message : undefined;

  const input = (
    name: 'date' | 'mark' | 'wind' | 'competitionName' | 'city' | 'position',
    label: string,
    props: Record<string, string | number | undefined> = {},
    problem = problems[name],
    hint?: string,
  ) => (
    <Field label={label} error={problem} hint={hint}>
      {(control) => (
        <Input
          {...control}
          {...props}
          autoComplete="off"
          value={draft[name]}
          onChange={(e) => set({ [name]: e.target.value })}
        />
      )}
    </Field>
  );
  const select = (
    name: 'disciplineId' | 'context' | 'timing' | 'level' | 'state',
    label: string,
    children: ReactNode,
  ) => (
    <Field label={label} error={problems[name]}>
      {(control) => (
        <Select {...control} value={draft[name]} onChange={(e) => set({ [name]: e.target.value })}>
          {children}
        </Select>
      )}
    </Field>
  );
  const option = (value: string, label: string) => (
    <option key={value} value={value}>
      {label}
    </option>
  );

  let body: ReactNode;
  if (catalog.isError) {
    body = (
      <RetryNote
        message="Não foi possível carregar o formulário."
        onRetry={() => void catalog.refetch()}
      />
    );
  } else if (catalog.isPending) {
    body = <LoadingNote />;
  } else {
    body = (
      <form noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-4">
        {select(
          'disciplineId',
          'Prova',
          <>
            {option('', 'Escolha a prova')}
            {choices.map((d) => option(d.id, d.name))}
          </>,
        )}
        {select(
          'context',
          'Tipo',
          MARK_CONTEXTS.map((value) => option(value, markContextLabels[value])),
        )}
        {input('date', 'Data', { type: 'date', max: todayInBrazil() })}
        {input(
          'mark',
          'Marca',
          { maxLength: 50 },
          problems.mark ?? markError,
          discipline ? markHints[discipline.measurement] : undefined,
        )}
        {discipline?.measurement === 'time' &&
          select(
            'timing',
            'Cronometragem',
            <>
              {option('', 'Não informada')}
              {TIMING_METHODS.map((value) => option(value, timingMethodLabels[value]))}
            </>,
          )}
        {/* The decimal keyboard of a phone has no minus sign, so the wind is plain text. */}
        {showWind && input('wind', 'Vento (m/s)', { maxLength: 10 }, windError)}
        {draft.context === 'competition' && (
          <>
            {input('competitionName', 'Nome da competição', { maxLength: 120 })}
            {select(
              'level',
              'Nível',
              <>
                {option('', 'Não informado')}
                {COMPETITION_LEVELS.map((value) => option(value, competitionLevelLabels[value]))}
              </>,
            )}
            {input('city', 'Cidade', { maxLength: 80 })}
            {select(
              'state',
              'UF',
              <>
                {option('', 'Não informada')}
                {stateOptions.map(({ value, label }) => option(value, label))}
              </>,
            )}
            {input('position', 'Colocação', { inputMode: 'numeric', maxLength: 3 })}
          </>
        )}
        <Field label="Observações">
          {(control) => (
            <textarea
              {...control}
              rows={2}
              maxLength={500}
              className={TEXTAREA_CLASS}
              value={draft.notes}
              onChange={(e) => set({ notes: e.target.value })}
            />
          )}
        </Field>
        {message && !markError && !windError && <FormError>{message}</FormError>}
        <DialogActions
          submitLabel="Salvar"
          pendingLabel="Salvando…"
          pending={create.isPending || update.isPending}
          onCancel={onClose}
        />
      </form>
    );
  }

  return (
    <Dialog title={row ? 'Editar marca' : 'Adicionar marca'} onClose={onClose}>
      {body}
    </Dialog>
  );
}
