import { suggestDisciplines, type ResultMeasurement } from '@escolinha/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { DISCIPLINE_LABEL, disciplineName, NO_DISCIPLINE } from './discipline-labels';
import { useLinkDisciplines } from './use-link-disciplines';

/**
 * "Prova (para recordes)" of one exercise that records results (M7-D21). The one exact suggestion
 * is shown pre-selected but is not the value: it only becomes one when the coach confirms it or
 * chooses. Several candidates are listed.
 */
export function DisciplineField({
  id,
  exercise,
  distance,
  measurement,
  value,
  linkedId,
  onChange,
  onConfirm = onChange,
  disabled = false,
}: {
  id: string;
  exercise: string;
  distance: string | null;
  measurement: ResultMeasurement;
  value: string | null;
  /** The link the exercise already had: it stays offered even if deactivated since. */
  linkedId: string | null;
  onChange: (disciplineId: string | null) => void;
  /** "Confirmar prova" on the suggestion; by default it only chooses it. */
  onConfirm?: (disciplineId: string) => void;
  disabled?: boolean;
}) {
  const catalog = useLinkDisciplines(true);
  /** Once the coach chose something, "Nenhuma prova" included, nothing is pre-selected again. */
  const [touched, setTouched] = useState(false);

  if (catalog.isPending) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando provas…
      </p>
    );
  }
  if (catalog.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-2 text-sm">
        <p>Não foi possível carregar as provas.</p>
        <Button type="button" variant="secondary" onClick={() => void catalog.refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  }

  const choose = (disciplineId: string | null) => {
    setTouched(true);
    onChange(disciplineId);
  };

  const options = catalog.data.filter(
    (discipline) =>
      discipline.active &&
      discipline.kind === 'individual' &&
      discipline.measurement === measurement,
  );
  const kept = [...new Set([linkedId, value])].filter(
    (other): other is string => other !== null && !options.some((option) => option.id === other),
  );
  const { candidates, preselected } = suggestDisciplines(
    { exercise, distance, resultMeasurement: measurement },
    catalog.data,
  );
  const suggestion = value === null && !touched ? preselected : null;
  const listed = value === null && preselected === null ? candidates : [];

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {DISCIPLINE_LABEL}
      </label>
      <Select
        id={id}
        disabled={disabled}
        value={value ?? suggestion?.id ?? ''}
        onChange={(event) => choose(event.target.value || null)}
      >
        <option value="">{NO_DISCIPLINE}</option>
        {kept.map((other) => (
          <option key={other} value={other}>
            {disciplineName(other, catalog.data)}
          </option>
        ))}
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </Select>
      {suggestion && (
        <div className="flex flex-col items-start gap-2 rounded-md border border-accent bg-attention p-3 text-sm">
          <p className="break-words font-medium">Sugestão: {suggestion.name} — confirmar?</p>
          <p>A prova só é salva depois de confirmar.</p>
          <Button
            type="button"
            variant="secondary"
            disabled={disabled}
            onClick={() => {
              setTouched(true);
              onConfirm(suggestion.id);
            }}
          >
            Confirmar prova
          </Button>
        </div>
      )}
      {listed.length > 0 && (
        <div className="flex flex-col gap-2 text-sm">
          <p>Provas que combinam com o exercício:</p>
          <ul aria-label="Provas sugeridas" className="flex flex-wrap gap-2">
            {listed.map((candidate) => (
              <li key={candidate.id} className="max-w-full">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={disabled}
                  className="h-auto min-h-11 max-w-full whitespace-normal"
                  onClick={() => choose(candidate.id)}
                >
                  {candidate.name}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
