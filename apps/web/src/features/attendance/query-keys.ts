/**
 * The key of the roll call screen's opening query (`/chamada/:assignmentId`). It is not a generated
 * key (opening is a POST), so whoever changes attendance elsewhere finds it through here.
 */
export const ROLL_CALL_QUERY_PREFIX = ['attendance', 'open'] as const;

export function rollCallQueryKey(userId: string, assignmentId: string) {
  return [...ROLL_CALL_QUERY_PREFIX, userId, assignmentId] as const;
}

/** The decider's queue (M6-D14): the badge on "Frequência" and its tab read the same query. */
export const PENDING_QUEUE_QUERY = { query: { status: 'pending' as const } };
