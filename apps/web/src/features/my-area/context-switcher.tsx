import { getApiAthletesByIdWeekOptions, type ActingFor } from '@escolinha/api-client';
import { currentIsoWeek } from '@escolinha/shared';
import { useQueries } from '@tanstack/react-query';
import { useId } from 'react';
import { useMatch, useNavigate, useSearchParams } from 'react-router';
import { NewsBadge, newsLabel } from '@/components/news-badge';
import { Select } from '@/components/ui/select';
import {
  contextLabel,
  myAreaPath,
  rememberAthleteId,
  useActingContext,
} from './use-acting-context';
import { newsCount } from './use-athlete-week';
import { eventNewsCount, useEventNotices } from './use-event-notices';

/**
 * The news of every area the user can open, in the order given, counted as on the "Agenda" tab:
 * one week per athlete plus the event notices. Zero while loading or when it cannot be read.
 */
function useNewsPerArea(entries: readonly ActingFor[]): number[] {
  const week = currentIsoWeek(new Date());
  const weeks = useQueries({
    queries: entries.map(({ athleteId }) => ({
      ...getApiAthletesByIdWeekOptions({ path: { id: athleteId }, query: { week } }),
      retry: false,
      // The panel is left open on a phone: coming back to it asks again.
      refetchOnWindowFocus: true,
    })),
  });
  const notices = useEventNotices({ enabled: entries.length > 0 });
  return weeks.map(
    (query, index) =>
      newsCount(query.data) + eventNewsCount(notices.data, entries[index]?.athleteId ?? ''),
  );
}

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
  const news = useNewsPerArea(entries);
  if (entries.length === 0) return null;

  const current = entries.find((entry) => entry.athleteId === match?.params.athleteId);
  // The closed list shows only the current area: the badge says there is more in the others.
  // With a single area there are no others, even on a screen outside it.
  const elsewhere =
    entries.length > 1
      ? entries.reduce(
          (sum, entry, index) => (entry === current ? sum : sum + (news[index] ?? 0)),
          0,
        )
      : 0;

  /** The same tab, week and month for the other athlete; an opened training belongs to this one. */
  function keptSearch() {
    if (match === null) return '';
    const kept = new URLSearchParams();
    for (const name of ['aba', 'week', 'mes']) {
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
        className="min-w-0 max-w-xs flex-1"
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
        {entries.map((entry, index) => {
          const count = news[index] ?? 0;
          return (
            <option key={entry.athleteId} value={entry.athleteId}>
              {count > 0 ? `${contextLabel(entry)} (${newsLabel(count)})` : contextLabel(entry)}
            </option>
          );
        })}
      </Select>
      <NewsBadge
        count={elsewhere}
        label={`${newsLabel(elsewhere)} em outras áreas`}
        className="shrink-0"
      />
    </div>
  );
}
