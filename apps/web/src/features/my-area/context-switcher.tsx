import { useId } from 'react';
import { useMatch, useNavigate, useSearchParams } from 'react-router';
import { Select } from '@/components/ui/select';
import {
  contextLabel,
  myAreaPath,
  rememberAthleteId,
  useActingContext,
} from './use-acting-context';

/**
 * Picks whose area the panel shows. Hidden when the user acts for nobody. Choosing only changes
 * the URL (and remembers the id); it grants nothing, the API checks every request.
 */
export function ContextSwitcher() {
  const { entries } = useActingContext();
  const match = useMatch('/minha-area/:athleteId');
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const id = useId();
  if (entries.length === 0) return null;

  const current = entries.find((entry) => entry.athleteId === match?.params.athleteId);

  /** The same tab and week for the other athlete; an opened training belongs to this one. */
  function keptSearch() {
    if (match === null) return '';
    const kept = new URLSearchParams();
    for (const name of ['aba', 'week']) {
      const value = params.get(name);
      if (value !== null) kept.set(name, value);
    }
    return kept.toString();
  }

  return (
    <div className="flex items-center gap-3 border-b border-border bg-muted px-4 py-2">
      <label htmlFor={id} className="text-sm font-medium">
        Área
      </label>
      <Select
        id={id}
        className="max-w-xs flex-1"
        value={current?.athleteId ?? ''}
        onChange={(event) => {
          rememberAthleteId(event.target.value);
          void navigate({ pathname: myAreaPath(event.target.value), search: keptSearch() });
        }}
      >
        {current === undefined && (
          <option value="" disabled>
            Escolher…
          </option>
        )}
        {entries.map((entry) => (
          <option key={entry.athleteId} value={entry.athleteId}>
            {contextLabel(entry)}
          </option>
        ))}
      </Select>
    </div>
  );
}
