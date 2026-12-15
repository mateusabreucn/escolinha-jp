import {
  putApiAssignmentsByIdFeedbackByAthleteIdMutation,
  type Feedback,
} from '@escolinha/api-client';
import { MAX_COMMENT_LENGTH, MOODS, moodLabels, type ResultMeasurement } from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { messageForError, readApiError } from '@/features/auth/api-error';
import { FormError, StatusNote } from '@/features/groups/ui-parts';
import { TEXTAREA_CLASS } from '@/features/trainings/form-parts';
import type { RecordedItem } from '@/features/trainings/recorded-items';
import { useRefreshAnswer } from '@/features/trainings/use-refresh-feedback';
import {
  answerBody,
  draftOf,
  markKey,
  refusedMarkKey,
  sentMarks,
  type AnswerDraft,
} from './answer-draft';
import { draftKey, useAnswerDrafts } from './answer-drafts';

const SEND_ERROR = 'Não foi possível enviar a resposta. Tente novamente.';
const COMPLETED_REQUIRED = 'Escolha se o treino foi feito.';

/** The refusals whose pt-BR message the API writes for the screen (feedback service). */
const API_MESSAGE_CODES = [
  'assignment_not_found',
  'feedback_family_only',
  'feedback_not_open',
  'invalid_mark',
  'invalid_result',
  'validation_failed',
];
/** Refusals that mean the training or the assignment changed since it was loaded. */
const OUTDATED_CODES = ['assignment_not_found', 'feedback_not_open', 'invalid_result'];

const measurementHints: Record<ResultMeasurement, string> = {
  time: 'Tempo, por exemplo 12"5 ou 1:05,3.',
  distance: 'Distância em metros, por exemplo 5,20.',
  height: 'Altura em metros, por exemplo 1,45.',
};

const RPE_OPTIONS = Array.from({ length: 10 }, (_, index) => String(index + 1));

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
    </div>
  );
}

function Completed({
  value,
  error,
  onChange,
}: {
  value: AnswerDraft['completed'];
  error: string | null;
  onChange: (value: 'yes' | 'no') => void;
}) {
  const name = useId();
  const errorId = useId();
  const options = [
    { value: 'yes', label: 'Feito' },
    { value: 'no', label: 'Não feito' },
  ] as const;
  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={error ? errorId : undefined}>
      <legend className="mb-1 text-sm font-medium">O treino foi feito?</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border px-3 text-sm font-medium has-checked:border-primary has-checked:bg-muted has-checked:font-semibold"
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="size-4 accent-primary"
            />
            {option.label}
          </label>
        ))}
      </div>
      {error !== null && (
        <p id={errorId} role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** One field per repetition of an item that records a result (M5-D7). */
function Marks({
  item,
  marks,
  refused,
  inputId,
  onChange,
}: {
  item: RecordedItem;
  marks: AnswerDraft['marks'];
  refused: { key: string; message: string } | null;
  inputId: (key: string) => string;
  onChange: (key: string, text: string) => void;
}) {
  const hintId = useId();
  const errorId = useId();
  const keys = Array.from({ length: item.repetitions }, (_, index) =>
    markKey(item.itemId, index + 1),
  );
  const wrong = refused !== null && keys.includes(refused.key) ? refused : null;
  return (
    <fieldset className="flex min-w-0 flex-col gap-2 rounded-lg border border-border p-3">
      <legend className="max-w-full wrap-anywhere px-1 text-sm font-semibold">
        {item.exercise}
      </legend>
      <p id={hintId} className="text-sm text-muted-foreground">
        {measurementHints[item.measurement]}
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {keys.map((key, index) => {
          const invalid = wrong?.key === key;
          return (
            <div key={key} className="flex min-w-0 flex-col gap-1">
              <Label htmlFor={inputId(key)}>Repetição {index + 1}</Label>
              <Input
                id={inputId(key)}
                // A time may need ' and :, which the decimal keyboard of a phone does not have.
                inputMode={item.measurement === 'time' ? 'text' : 'decimal'}
                autoComplete="off"
                maxLength={50}
                aria-invalid={invalid || undefined}
                aria-describedby={invalid ? `${errorId} ${hintId}` : hintId}
                className="aria-invalid:border-danger"
                value={marks[key] ?? ''}
                onChange={(event) => onChange(key, event.target.value)}
              />
            </div>
          );
        })}
      </div>
      {wrong !== null && (
        <p id={errorId} role="alert" className="text-sm font-medium text-danger">
          {wrong.message}
        </p>
      )}
    </fieldset>
  );
}

/**
 * The athlete's answer (M5-D13), sent or replaced at any time from the training's date on: there
 * is no lock, comments or not. The API checks the marks and who may answer.
 */
export function AnswerForm({
  assignmentId,
  athleteId,
  feedback,
  items,
}: {
  assignmentId: string;
  athleteId: string;
  feedback: Feedback | null;
  items: RecordedItem[];
}) {
  const formId = useId();
  const inputId = (key: string) => `${formId}-${key}`;
  const savedAt = feedback?.updatedAt ?? '';
  const drafts = useAnswerDrafts();
  const key = draftKey(athleteId, assignmentId);
  // What was typed before leaving this training comes back with it.
  const [form, setForm] = useState(
    () => drafts?.get(key) ?? { draft: draftOf(feedback), basedOn: savedAt, dirty: false },
  );
  // A newer answer (a refetch, or the other person of the family) replaces an untouched form.
  if (!form.dirty && savedAt > form.basedOn) {
    setForm({ draft: draftOf(feedback), basedOn: savedAt, dirty: false });
  }
  const { draft } = form;
  useEffect(() => {
    if (form.dirty) drafts?.set(key, form);
    else drafts?.delete(key);
  }, [drafts, key, form]);
  const [missing, setMissing] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ key: string; message: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const refresh = useRefreshAnswer();
  const submit = useMutation({
    ...putApiAssignmentsByIdFeedbackByAthleteIdMutation(),
    // On the hook and not on `mutate`: this runs even when the screen was left while sending.
    onSuccess: () => {
      drafts?.delete(key);
      void refresh();
    },
    onError: (error) => {
      if (OUTDATED_CODES.includes(readApiError(error)?.code ?? '')) void refresh();
    },
  });

  useEffect(() => {
    if (refused !== null) document.getElementById(`${formId}-${refused.key}`)?.focus();
  }, [refused, formId]);

  function change(patch: Partial<AnswerDraft>) {
    setForm((current) => ({ ...current, dirty: true, draft: { ...current.draft, ...patch } }));
  }

  function changeMark(key: string, text: string) {
    if (refused?.key === key) setRefused(null);
    change({ marks: { ...draft.marks, [key]: text } });
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    submit.reset();
    setRefused(null);
    setProblem(null);
    const { completed } = draft;
    if (completed === '') {
      setMissing(COMPLETED_REQUIRED);
      return;
    }
    const marks = sentMarks(draft, items);
    submit.mutate(
      { path: { id: assignmentId, athleteId }, body: answerBody({ ...draft, completed }, marks) },
      {
        onSuccess: (saved) =>
          setForm((current) => ({ ...current, dirty: false, basedOn: saved.updatedAt })),
        onError: (error) => {
          const message = messageForError(error, API_MESSAGE_CODES, SEND_ERROR);
          const key =
            readApiError(error)?.code === 'invalid_mark' ? refusedMarkKey(message, marks) : null;
          if (key === null) setProblem(message);
          else setRefused({ key, message });
        },
      },
    );
  }

  const answered = feedback !== null || submit.isSuccess;

  return (
    <form noValidate onSubmit={onSubmit}>
      {/* Locked while sending: what is on screen is what was sent. */}
      <fieldset disabled={submit.isPending} className="flex min-w-0 flex-col gap-4">
        <Completed
          value={draft.completed}
          error={missing}
          onChange={(completed) => {
            setMissing(null);
            change({ completed });
          }}
        />
        {items.map((item) => (
          <Marks
            key={item.itemId}
            item={item}
            marks={draft.marks}
            refused={refused}
            inputId={inputId}
            onChange={changeMark}
          />
        ))}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Esforço (1 a 10)">
            {(id) => (
              <Select
                id={id}
                value={draft.rpe}
                onChange={(event) => change({ rpe: event.target.value })}
              >
                <option value="">Não informar</option>
                {RPE_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Humor">
            {(id) => (
              <Select
                id={id}
                value={draft.mood}
                onChange={(event) => change({ mood: event.target.value as AnswerDraft['mood'] })}
              >
                <option value="">Não informar</option>
                {MOODS.map((mood) => (
                  <option key={mood} value={mood}>
                    {moodLabels[mood]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Sentiu dor?">
            {(id) => (
              <Select
                id={id}
                value={draft.pain}
                onChange={(event) => change({ pain: event.target.value as AnswerDraft['pain'] })}
              >
                <option value="">Não informar</option>
                <option value="no">Não</option>
                <option value="yes">Sim</option>
              </Select>
            )}
          </Field>
        </div>
        {draft.pain === 'yes' && (
          <Field label="Onde doeu?">
            {(id) => (
              <Input
                id={id}
                maxLength={200}
                autoComplete="off"
                value={draft.painLocation}
                onChange={(event) => change({ painLocation: event.target.value })}
              />
            )}
          </Field>
        )}
        <Field label="Comentário">
          {(id) => (
            <textarea
              id={id}
              rows={3}
              maxLength={MAX_COMMENT_LENGTH}
              className={TEXTAREA_CLASS}
              value={draft.comment}
              onChange={(event) => change({ comment: event.target.value })}
            />
          )}
        </Field>
        {problem !== null && <FormError>{problem}</FormError>}
        {submit.isSuccess && !form.dirty && <StatusNote>Resposta enviada.</StatusNote>}
        <Button type="submit">
          {submit.isPending ? 'Enviando…' : answered ? 'Atualizar resposta' : 'Enviar resposta'}
        </Button>
      </fieldset>
    </form>
  );
}
