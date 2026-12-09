/**
 * The key of the roll call screen's opening query (`/chamada/…`). It is not a generated key
 * (opening is a POST), so whoever changes attendance elsewhere finds it through here.
 */
export const ROLL_CALL_QUERY_PREFIX = ['attendance', 'open'] as const;

/** `rollCall` is the `targetKey` of what is being called: for a training, its assignment id. */
export function rollCallQueryKey(userId: string, rollCall: string) {
  return [...ROLL_CALL_QUERY_PREFIX, userId, rollCall] as const;
}

/** The decider's queue (M6-D14): the badge on "Frequência" and its tab read the same query. */
export const PENDING_QUEUE_QUERY = { query: { status: 'pending' as const } };
