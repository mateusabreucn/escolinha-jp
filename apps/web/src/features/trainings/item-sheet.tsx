import { type ResultMeasurement } from '@escolinha/shared';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { emptyItem, validateItem, type ItemDraft, type ItemErrors } from './editor-state';
import { DisciplineField } from './discipline-field';
import { FormField, TEXTAREA_CLASS } from './form-parts';
import { RESULT_MEASUREMENT_OPTIONS, resultMeasurementLabels } from './labels';

interface ItemSheetProps {
  /** The block the item goes into, as the coach reads it ("Aquecimento"). */
  blockLabel: string;
  /** The item being edited, or `null` for a new one. */
  initial: ItemDraft | null;
  onSubmit: (item: ItemDraft) => void;
  onClose: () => void;
}

/**
 * Adds or edits one item. On a phone `Dialog` is a sheet at the bottom of the screen, which keeps
 * the long form in thumb reach; from `sm` up it is centered.
 */
export function ItemSheet({ blockLabel, initial, onSubmit, onClose }: ItemSheetProps) {
  const baseId = useId();
  const [draft, setDraft] = useState<ItemDraft>(() => initial ?? emptyItem());
  const [errors, setErrors] = useState<ItemErrors>({});

  const set = <K extends keyof ItemDraft>(key: K, value: ItemDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // The sheet is a portal: its submit would otherwise bubble to the editor's own form.
    event.stopPropagation();
    const found = validateItem(draft);
    setErrors(found);
    if (Object.keys(found).length === 0) onSubmit(draft);
  }

  const id = (name: string) => `${baseId}-${name}`;

  return (
    <Dialog title={initial ? 'Editar item' : `Novo item em ${blockLabel}`} onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-3">
        <FormField id={id('exercise')} label="Exercício" error={errors.exercise}>
          {(describedBy) => (
            <Input
              id={id('exercise')}
              maxLength={200}
              autoComplete="off"
              aria-invalid={errors.exercise ? true : undefined}
              aria-describedby={describedBy}
              value={draft.exercise}
              onChange={(event) => set('exercise', event.target.value)}
            />
          )}
        </FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField id={id('sets')} label="Séries" error={errors.sets}>
            {(describedBy) => (
              <Input
                id={id('sets')}
                inputMode="numeric"
                autoComplete="off"
                maxLength={3}
                aria-invalid={errors.sets ? true : undefined}
                aria-describedby={describedBy}
                value={draft.sets}
                onChange={(event) => set('sets', event.target.value)}
              />
            )}
          </FormField>
          <FormField id={id('reps')} label="Repetições">
            {(describedBy) => (
              <Input
                id={id('reps')}
                maxLength={100}
                autoComplete="off"
                aria-describedby={describedBy}
                value={draft.reps}
                onChange={(event) => set('reps', event.target.value)}
              />
            )}
          </FormField>
          <FormField id={id('distance')} label="Distância">
            {(describedBy) => (
              <Input
                id={id('distance')}
                maxLength={100}
                autoComplete="off"
                aria-describedby={describedBy}
                value={draft.distance}
                onChange={(event) => set('distance', event.target.value)}
              />
            )}
          </FormField>
          <FormField id={id('target')} label="Meta">
            {(describedBy) => (
              <Input
                id={id('target')}
                maxLength={100}
                autoComplete="off"
                aria-describedby={describedBy}
                value={draft.target}
                onChange={(event) => set('target', event.target.value)}
              />
            )}
          </FormField>
        </div>
        <FormField id={id('rest')} label="Descanso">
          {(describedBy) => (
            <Input
              id={id('rest')}
              maxLength={100}
              autoComplete="off"
              aria-describedby={describedBy}
              value={draft.rest}
              onChange={(event) => set('rest', event.target.value)}
            />
          )}
        </FormField>
        <FormField id={id('notes')} label="Observações">
          {(describedBy) => (
            <textarea
              id={id('notes')}
              rows={3}
              maxLength={2000}
              className={TEXTAREA_CLASS}
              aria-describedby={describedBy}
              value={draft.notes}
              onChange={(event) => set('notes', event.target.value)}
            />
          )}
        </FormField>
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
          <input
            type="checkbox"
            className="size-5 accent-primary"
            checked={draft.recordsResult}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                recordsResult: event.target.checked,
                resultMeasurement: event.target.checked ? current.resultMeasurement : '',
              }))
            }
          />
          Registrar resultado
        </label>
        {draft.recordsResult && (
          <FormField
            id={id('measurement')}
            label="O que medir"
            hint="O atleta informa o resultado de cada repetição."
            error={errors.resultMeasurement}
          >
            {(describedBy) => (
              <Select
                id={id('measurement')}
                aria-invalid={errors.resultMeasurement ? true : undefined}
                aria-describedby={describedBy}
                value={draft.resultMeasurement}
                onChange={(event) =>
                  // A link to a discipline measured otherwise is refused by the API.
                  setDraft((current) => ({
                    ...current,
                    resultMeasurement: event.target.value as ResultMeasurement | '',
                    disciplineId: null,
                  }))
                }
              >
                <option value="">Escolha…</option>
                {RESULT_MEASUREMENT_OPTIONS.map((measurement) => (
                  <option key={measurement} value={measurement}>
                    {resultMeasurementLabels[measurement]}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        )}
        {draft.recordsResult && draft.resultMeasurement !== '' && (
          <DisciplineField
            // Another measurement is another question: the suggestion is offered again.
            key={draft.resultMeasurement}
            id={id('discipline')}
            exercise={draft.exercise}
            distance={draft.distance}
            measurement={draft.resultMeasurement}
            value={draft.disciplineId}
            linkedId={
              initial?.resultMeasurement === draft.resultMeasurement ? initial.disciplineId : null
            }
            onChange={(disciplineId) => set('disciplineId', disciplineId)}
          />
        )}
        {errors.text && (
          <p role="alert" className="text-sm font-medium text-danger">
            {errors.text}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit">{initial ? 'Salvar item' : 'Adicionar item'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
