/** The dates of one `group_members` row, as `YYYY-MM-DD`. An empty `leftAt` means still a member. */
export interface Membership {
  joinedAt: string;
  leftAt?: string | null;
}

/**
 * Whether a membership covers a calendar day (M5-D9): `joinedAt ≤ date` and (`leftAt` empty or
 * `leftAt > date`). The left day itself is outside. ISO dates compare correctly as strings.
 */
export function isMemberOn(membership: Membership, date: string): boolean {
  if (membership.joinedAt > date) return false;
  return !membership.leftAt || membership.leftAt > date;
}
