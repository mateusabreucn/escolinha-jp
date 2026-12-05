/**
 * The key of the roll call screen's opening query (`/chamada/:assignmentId`). It is not a generated
 * key (opening is a POST), so whoever changes attendance elsewhere finds it through here.
 */
export const ROLL_CALL_QUERY_PREFIX = ['attendance', 'open'] as const;

export function rollCallQueryKey(userId: string, assignmentId: string) {
  return [...ROLL_CALL_QUERY_PREFIX, userId, assignmentId] as const;
}
