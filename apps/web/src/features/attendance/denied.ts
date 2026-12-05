import { readApiError } from '@/features/auth/api-error';

/** The API hides what the viewer may not see as a 404 (M6-D19); a 403 reads the same here. */
const DENIED_CODES = ['athlete_not_found', 'not_found', 'forbidden'];

export function isDenied(error: unknown): boolean {
  const code = readApiError(error)?.code;
  return code !== undefined && DENIED_CODES.includes(code);
}
