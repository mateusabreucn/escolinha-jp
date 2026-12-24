import type { AthleteRef } from './athlete-access.js';

/**
 * An athlete's conversation as written to (DEV-351): whether the athlete can log in now (a `users`
 * row for the athlete's person, `active` and not deleted). A guardian posts only when they cannot.
 */
export interface ChatPostRef extends AthleteRef {
  athleteHasActiveLogin: boolean;
}

/** One message of an athlete's conversation, as the service loads it. */
export interface ChatMessageRef extends AthleteRef {
  message: { authorUserId: string; deleted: boolean };
}
