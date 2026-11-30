import type { ActingFor } from '@escolinha/api-client';
import { useCurrentActor } from '@/features/auth/use-current-actor';

/** The only thing kept in the browser: the id of the athlete whose area was opened last. */
export const STORAGE_KEY = 'escolinha-jp:my-area:athlete-id';

function readStoredId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function rememberAthleteId(athleteId: string) {
  try {
    localStorage.setItem(STORAGE_KEY, athleteId);
  } catch {
    // Storage is blocked (private window, site data off): the choice just isn't remembered.
  }
}

export function myAreaPath(athleteId: string) {
  return `/minha-area/${athleteId}`;
}

/** "Minha área" for the user's own athlete record, "Área de <first name>" for a guardian entry. */
export function contextLabel(entry: ActingFor) {
  if (entry.relation === 'self') return 'Minha área';
  const firstName = entry.fullName.trim().split(/\s+/)[0] ?? entry.fullName;
  return `Área de ${firstName}`;
}

/**
 * Whose area the user can open, from `actingFor` in `GET /auth/me`. A stored id is only used when
 * it is still in that list; otherwise the first entry wins. This only decides what the switcher
 * offers: the API checks the athlete id on every request.
 */
export function useActingContext() {
  const { user } = useCurrentActor();
  const entries = user?.actingFor ?? [];
  const storedId = readStoredId();
  const fallback = entries.find((entry) => entry.athleteId === storedId) ?? entries[0];
  return { entries, defaultAthleteId: fallback?.athleteId ?? null };
}
