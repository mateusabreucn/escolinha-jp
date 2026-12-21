import {
  getApiCatalogsDisciplinesOptions,
  getApiEventsByIdParticipationsOptions,
  patchApiCompetitionResultsByIdMutation,
  postApiParticipationsByIdResultsMutation,
  type CompetitionResult,
} from '@escolinha/api-client';
import {
  can,
  QUALIFICATION_KINDS,
  qualificationLabels,
  RESULT_PHASES,
  RESULT_STATUSES,
  resultPhaseLabels,
  resultStatusLabels,
  TIMING_METHODS,
  timingMethodLabels,
  eventDays,
  type Measurement,
} from '@escolinha/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { DateField } from '@/components/ui/date-field';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { DialogActions, FormError, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { useCategories } from './event-queries';
import { NO_PARTICIPANTS_FOR_RESULT, RESULT_SAVE_ERROR, resultErrorMessage } from './labels';
import type { ParticipantRow } from './pending';
import { AttemptFields } from './result-attempts';
import { Field, type ControlProps } from './result-field';
import { useInvalidateResults } from './result-queries';
import {
  createBody,
  draftOf,
  draftProblems,
  hasAttempts,
  updateBody,
  type DisciplineTraits,
  type Problems,
  type ResultDraft,
} from './result-values';

const markHints: Record<Measurement, string> = {
  time: 'Tempo, por exemplo 12"34 ou 1:05,30.',
  distance: 'Distância em metros, por exemplo 5,20.',
  height: 'Altura em metros, por exemplo 1,45.',
  points: 'Total de pontos, por exemplo 2350.',
};

/** A time may need ' " and :, which the decimal keyboard of a phone does not have. */
const markKeyboards = {
  time: 'text',
  distance: 'decimal',
  height: 'decimal',
  points: 'numeric',
} as const;

interface Choice {
  id: string;
  name: string;
  measurement: Measurement;
  windMeasured: boolean;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'pt-BR');

const options = <T extends string>(values: readonly T[], labels: Record<T, string>) =>
  values.map((value) => (
    <option key={value} value={value}>
      {labels[value]}
    </option>
  ));

/**
 * Records a result, or changes `row` (M7-D17, D18). An edit sends only what changed, and clears
 * what the new status or discipline no longer has.
 */
export function ResultDialog({
  event,
  participationId,
  row,
  recorded,
  onClose,
}: {
  /** The event, whose days are the ones a result may have happened on. */
  event: { id: string; startsAt: string; endsAt: string };
  /** A family records for this participation: no athlete to choose, no participant list. */
  participationId?: string;
  row: CompetitionResult | null;
  /** The event's results, to pre-fill a discipline the athlete has none for. */
  recorded: readonly CompetitionResult[];
  onClose: () => void;
}) {
  const { actor } = useCurrentActor();
  const invalidate = useInvalidateResults();
  const choosesAthlete = row === null && participationId === undefined;
  const days = eventDays(event);
  const [draft, setDraft] = useState(() => ({
    ...draftOf(row, days[0] ?? ''),
    ...(participationId === undefined ? {} : { participationId }),
  }));
  const [problems, setProblems] = useState<Problems>({});
  const catalog = useQuery({
    ...getApiCatalogsDisciplinesOptions(
      can(actor, 'catalogs.manage') ? { query: { includeInactive: 'true' } } : undefined,
    ),
    retry: false,
  });
  const participants = useQuery({
    ...getApiEventsByIdParticipationsOptions({ path: { id: event.id } }),
    enabled: choosesAthlete,
    retry: false,
  });
  const categories = useCategories();
  const create = useMutation({
    ...postApiParticipationsByIdResultsMutation(),
    onSettled: invalidate,
  });
  const update = useMutation({
    ...patchApiCompetitionResultsByIdMutation(),
    onSettled: invalidate,
  });
  const pending = create.isPending || update.isPending;
  const error = create.error ?? update.error;

  const set = (change: Partial<ResultDraft>) => setDraft((now) => ({ ...now, ...change }));

  const athletes: readonly ParticipantRow[] = [...(participants.data?.participants ?? [])].sort(
    byName,
  );
  const entered = athletes.find((a) => a.participationId === draft.participationId)?.disciplines;

  // A deactivated discipline is offered only to the row that already has it.
  const choices: Choice[] = (catalog.data ?? []).filter(
    (d) => d.active || d.id === row?.discipline.id,
  );
  if (row && catalog.data && !choices.some((d) => d.id === row.discipline.id)) {
    // Who cannot read deactivated disciplines learns of the wind only from the row.
    const windMeasured =
      row.wind !== null || (row.attempts ?? []).some((attempt) => 'wind' in attempt);
    choices.unshift({ ...row.discipline, windMeasured });
  }
  const discipline = choices.find((d) => d.id === draft.disciplineId) ?? null;
  const traits: DisciplineTraits | null = discipline;

  function chooseDiscipline(disciplineId: string) {
    const next = choices.find((d) => d.id === disciplineId);
    // Attempts of one kind of event mean nothing in another.
    const kept = next?.measurement === discipline?.measurement || !discipline;
    set({ disciplineId, ...(kept ? {} : { attempts: [] }) });
  }

  function chooseAthlete(participationId: string) {
    set({ participationId });
    const theirs = athletes.find((a) => a.participationId === participationId)?.disciplines ?? [];
    const open = theirs.filter((d) => choices.some((choice) => choice.id === d.id));
    const next =
      open.find(
        (d) =>
          !recorded.some((r) => r.participationId === participationId && r.discipline.id === d.id),
      ) ?? open[0];
    if (next) chooseDiscipline(next.id);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const found = draftProblems(draft, traits);
    setProblems(found);
    if (Object.keys(found).length > 0 || !traits) return;
    create.reset();
    update.reset();
    if (!row) {
      create.mutate(
        { path: { id: draft.participationId }, body: createBody(draft, traits) },
        { onSuccess: onClose },
      );
      return;
    }
    const body = updateBody(row, draft, traits);
    if (!body) return onClose();
    update.mutate({ path: { id: row.id }, body }, { onSuccess: onClose });
  }

  const code = readApiError(error)?.code;
  const message = error ? resultErrorMessage(error, RESULT_SAVE_ERROR) : undefined;
  const showMark = draft.status === 'ok';
  const showWind = traits?.windMeasured ?? false;
  // The API's refusal of the mark or the wind is written under its field.
  const markError = code === 'invalid_mark' && showMark ? message : undefined;
  const windError = code === 'invalid_wind' && showWind ? message : undefined;
  const dateError =
    problems.resultDate ?? (code === 'result_date_out_of_event' ? message : undefined);

  const text = (
    name: 'position' | 'heatNumber' | 'lane' | 'bib' | 'dqRule' | 'points',
    label: string,
    maxLength: number,
    inputMode: 'numeric' | 'text' = 'numeric',
  ) => (
    <Field label={label} error={problems[name]}>
      {(control) => (
        <Input
          {...control}
          inputMode={inputMode}
          autoComplete="off"
          maxLength={maxLength}
          value={draft[name]}
          onChange={(e) => set({ [name]: e.target.value })}
        />
      )}
    </Field>
  );
  const choice = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    children: ReactNode,
    problem?: string,
  ) => (
    <Field label={label} error={problem}>
      {(control: ControlProps) => (
        <Select {...control} value={value} onChange={(e) => onChange(e.target.value)}>
          {children}
        </Select>
      )}
    </Field>
  );

  const disciplineOptions = (list: readonly Choice[]) =>
    list.map((d) => (
      <option key={d.id} value={d.id}>
        {d.name}
      </option>
    ));
  const isEntered = (d: Choice) => entered?.some((own) => own.id === d.id) ?? false;
  const own = choices.filter(isEntered);

  const categoryOptions: { id: string; name: string }[] = [...(categories.data ?? [])];
  if (row?.category && !categoryOptions.some((c) => c.id === row.category?.id)) {
    categoryOptions.push(row.category);
  }

  let body: ReactNode;
  if (catalog.isError || participants.isError) {
    body = (
      <RetryNote
        message="Não foi possível carregar o formulário."
        onRetry={() => {
          if (catalog.isError) void catalog.refetch();
          if (participants.isError) void participants.refetch();
        }}
      />
    );
  } else if (catalog.isPending || (choosesAthlete && participants.isPending)) {
    body = <LoadingNote />;
  } else if (choosesAthlete && athletes.length === 0) {
    body = <p>{NO_PARTICIPANTS_FOR_RESULT}</p>;
  } else {
    body = (
      <form noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-4">
        {choosesAthlete &&
          choice(
            'Atleta',
            draft.participationId,
            chooseAthlete,
            <>
              <option value="">Escolha o atleta</option>
              {athletes.map((a) => (
                <option key={a.participationId} value={a.participationId}>
                  {a.name}
                </option>
              ))}
            </>,
            problems.participationId,
          )}
        {choice(
          'Prova',
          draft.disciplineId,
          chooseDiscipline,
          <>
            <option value="">Escolha a prova</option>
            {own.length > 0 ? (
              <>
                <optgroup label="Provas do atleta">{disciplineOptions(own)}</optgroup>
                <optgroup label="Outras provas">
                  {disciplineOptions(choices.filter((d) => !isEntered(d)))}
                </optgroup>
              </>
            ) : (
              disciplineOptions(choices)
            )}
          </>,
          problems.disciplineId,
        )}
        {choice(
          'Fase',
          draft.phase,
          (phase) => set({ phase: phase as ResultDraft['phase'] }),
          <>
            <option value="">Escolha a fase</option>
            {options(RESULT_PHASES, resultPhaseLabels)}
          </>,
          problems.phase,
        )}
        <Field label="Data da prova" error={dateError}>
          {(control) => (
            <DateField
              {...control}
              min={days[0]}
              max={days.at(-1)}
              value={draft.resultDate}
              onChange={(e) => set({ resultDate: e.target.value })}
            />
          )}
        </Field>
        {choice(
          'Situação',
          draft.status,
          (status) => set({ status: status as ResultDraft['status'] }),
          options(RESULT_STATUSES, resultStatusLabels),
        )}
        {draft.status === 'dq' && text('dqRule', 'Regra da desclassificação', 20, 'text')}
        {showMark && (
          <Field
            label="Marca"
            hint={traits ? markHints[traits.measurement] : undefined}
            error={markError}
          >
            {(control) => (
              <Input
                {...control}
                inputMode={traits ? markKeyboards[traits.measurement] : 'text'}
                autoComplete="off"
                maxLength={50}
                value={draft.mark}
                onChange={(e) => set({ mark: e.target.value })}
              />
            )}
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          {text('position', 'Colocação', 4)}
          {showWind && (
            <Field label="Vento (m/s)" error={windError}>
              {(control) => (
                <Input
                  {...control}
                  // The decimal keyboard of a phone has no minus sign.
                  inputMode="text"
                  autoComplete="off"
                  maxLength={10}
                  value={draft.wind}
                  onChange={(e) => set({ wind: e.target.value })}
                />
              )}
            </Field>
          )}
          {text('heatNumber', 'Série', 3)}
          {text('lane', 'Raia', 3)}
          {text('bib', 'Número de peito', 10, 'text')}
          {traits?.measurement !== 'points' && text('points', 'Pontos (provas combinadas)', 6)}
        </div>
        {traits?.measurement === 'time' &&
          choice(
            'Cronometragem',
            draft.timing,
            (timing) => set({ timing: timing as ResultDraft['timing'] }),
            <>
              <option value="">Não informada</option>
              {options(TIMING_METHODS, timingMethodLabels)}
            </>,
          )}
        {choice(
          'Classificação',
          draft.qualification,
          (qualification) => set({ qualification: qualification as ResultDraft['qualification'] }),
          <>
            <option value="">Não informada</option>
            {options(QUALIFICATION_KINDS, qualificationLabels)}
          </>,
        )}
        {choice(
          'Categoria',
          draft.categoryId,
          (categoryId) => set({ categoryId }),
          <>
            <option value="">{row ? 'Sem categoria' : 'Categoria do atleta no ano'}</option>
            {categoryOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </>,
        )}
        {traits && hasAttempts(traits.measurement) && (
          <AttemptFields
            attempts={draft.attempts}
            traits={traits}
            problems={problems}
            onChange={(attempts) => set({ attempts })}
          />
        )}
        <Field label="Observações">
          {(control) => (
            <textarea
              {...control}
              rows={2}
              maxLength={500}
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              value={draft.notes}
              onChange={(e) => set({ notes: e.target.value })}
            />
          )}
        </Field>
        {message && !markError && !windError && !dateError && <FormError>{message}</FormError>}
        <DialogActions
          submitLabel="Salvar"
          pendingLabel="Salvando…"
          pending={pending}
          onCancel={onClose}
        />
      </form>
    );
  }

  return (
    <Dialog
      title={
        row
          ? `Editar resultado de ${row.athleteName}`
          : participationId === undefined
            ? 'Lançar resultado'
            : 'Lançar meu resultado'
      }
      onClose={onClose}
    >
      {body}
    </Dialog>
  );
}
