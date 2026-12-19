import { ATTEMPT_OUTCOMES, attemptOutcomeLabels, type AttemptOutcome } from '@escolinha/shared';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Field } from './result-field';
import {
  emptyAttempt,
  MAX_ATTEMPTS,
  MAX_HEIGHTS,
  type AttemptDraft,
  type DisciplineTraits,
  type Problems,
} from './result-values';

/**
 * The optional attempts of a field event (M7-D17): mark, foul or pass for jumps and throws, with
 * the wind of each when measured; height and `O`/`X`/`–` for vertical jumps.
 */
export function AttemptFields({
  attempts,
  traits,
  problems,
  onChange,
}: {
  attempts: AttemptDraft[];
  traits: DisciplineTraits;
  problems: Problems;
  onChange: (attempts: AttemptDraft[]) => void;
}) {
  const vertical = traits.measurement === 'height';
  const set = (index: number, change: Partial<AttemptDraft>) =>
    onChange(attempts.map((a, i) => (i === index ? { ...a, ...change } : a)));

  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="mb-1 text-sm font-semibold">Tentativas</legend>
      {vertical && attempts.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Na sequência, use O (passou o sarrafo), X (falhou) ou – (não tentou).
        </p>
      )}
      {attempts.map((attempt, index) => {
        const number = index + 1;
        const problem = (name: string) => problems[`attempt-${index}-${name}`];
        const markField = (label: string, name: 'mark' | 'height') => (
          <Field label={label} error={problem(name)}>
            {(control) => (
              <Input
                {...control}
                inputMode="decimal"
                autoComplete="off"
                maxLength={50}
                value={attempt[name]}
                onChange={(e) => set(index, { [name]: e.target.value })}
              />
            )}
          </Field>
        );
        return (
          <div key={index} className="flex min-w-0 items-start gap-2">
            <div className="grid min-w-0 flex-1 grid-cols-2 gap-2">
              {vertical ? (
                <>
                  {markField(`Altura da tentativa ${number}`, 'height')}
                  <Field label={`Sequência da tentativa ${number}`} error={problem('sequence')}>
                    {(control) => (
                      <Input
                        {...control}
                        autoComplete="off"
                        autoCapitalize="characters"
                        maxLength={3}
                        value={attempt.sequence}
                        onChange={(e) => set(index, { sequence: e.target.value.toUpperCase() })}
                      />
                    )}
                  </Field>
                </>
              ) : (
                <>
                  <Field label={`Tentativa ${number}`}>
                    {(control) => (
                      <Select
                        {...control}
                        value={attempt.outcome}
                        onChange={(e) => set(index, { outcome: e.target.value as AttemptOutcome })}
                      >
                        {ATTEMPT_OUTCOMES.map((outcome) => (
                          <option key={outcome} value={outcome}>
                            {attemptOutcomeLabels[outcome]}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  {attempt.outcome === 'mark' && markField(`Marca da tentativa ${number}`, 'mark')}
                  {traits.windMeasured && (
                    <Field label={`Vento da tentativa ${number}`} error={problem('wind')}>
                      {(control) => (
                        <Input
                          {...control}
                          // The decimal keyboard of a phone has no minus sign.
                          inputMode="text"
                          autoComplete="off"
                          maxLength={10}
                          value={attempt.wind}
                          onChange={(e) => set(index, { wind: e.target.value })}
                        />
                      )}
                    </Field>
                  )}
                </>
              )}
            </div>
            <Button
              type="button"
              variant="secondary"
              className="mt-6 min-w-11 px-0"
              aria-label={`Remover tentativa ${number}`}
              onClick={() => onChange(attempts.filter((_, i) => i !== index))}
            >
              <Trash2 aria-hidden className="size-4" />
            </Button>
          </div>
        );
      })}
      {attempts.length < (vertical ? MAX_HEIGHTS : MAX_ATTEMPTS) && (
        <Button
          type="button"
          variant="secondary"
          className="self-start"
          onClick={() => onChange([...attempts, emptyAttempt])}
        >
          <Plus aria-hidden className="size-4" />
          Adicionar tentativa
        </Button>
      )}
    </fieldset>
  );
}
