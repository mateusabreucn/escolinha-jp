import { readApiError } from '@/features/auth/api-error';

/**
 * The number of active athletes a 409 `confirmation_required` says the change would move, or
 * `null` for any other error. The generated client throws the parsed body, so it is read from it.
 */
export function affectedAthletesOf(error: unknown): number | null {
  if (readApiError(error)?.code !== 'confirmation_required') return null;
  const inner = (error as { error: Record<string, unknown> }).error;
  const count = inner.affectedAthletes;
  return typeof count === 'number' ? count : null;
}
