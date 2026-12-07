// Test support for the M7 matrix tests; excluded from the build (tsconfig.build.json).
import { ACTOR_USER_ID } from './matrix-actors.js';
import type { Actor, StoredRole } from '../types.js';

/** An event with no participation of an athlete the actor acts for. */
export const OPEN_EVENT = {
  eventId: 'event-1',
  access: 'open',
  cancelled: false,
  participantAthleteIds: [],
} as const;

/** An open event where `athlete-1` has a participation. */
export const OPEN_EVENT_OF_ATHLETE = { ...OPEN_EVENT, participantAthleteIds: ['athlete-1'] };

/** An exclusive event with no participation of an athlete the actor acts for (M7-D4). */
export const EXCLUSIVE_EVENT = { ...OPEN_EVENT, eventId: 'event-2', access: 'exclusive' } as const;

/** An exclusive event where `athlete-1` has a participation. */
export const EXCLUSIVE_EVENT_OF_ATHLETE = {
  ...EXCLUSIVE_EVENT,
  participantAthleteIds: ['athlete-1'],
};

/** The same, cancelled: reads keep working (M7-D8). */
export const CANCELLED_EXCLUSIVE_EVENT_OF_ATHLETE = {
  ...EXCLUSIVE_EVENT_OF_ATHLETE,
  cancelled: true,
};

/** An exclusive event the ref says `athlete-2` takes part in. */
export const EXCLUSIVE_EVENT_OF_OTHER_ATHLETE = {
  ...EXCLUSIVE_EVENT,
  participantAthleteIds: ['athlete-2'],
};

/** Event refs no rule may accept, for any actor, admin included. */
export const UNUSABLE_EVENTS = [
  undefined,
  null,
  {},
  42,
  'event-1',
  { ...EXCLUSIVE_EVENT_OF_ATHLETE, eventId: '' },
  { ...EXCLUSIVE_EVENT_OF_ATHLETE, eventId: undefined },
  { ...EXCLUSIVE_EVENT_OF_ATHLETE, access: 'private' },
  { ...EXCLUSIVE_EVENT_OF_ATHLETE, access: undefined },
  { ...OPEN_EVENT, access: '' },
  { ...EXCLUSIVE_EVENT_OF_ATHLETE, participantAthleteIds: undefined },
  { ...EXCLUSIVE_EVENT_OF_ATHLETE, participantAthleteIds: null },
  { ...EXCLUSIVE_EVENT_OF_ATHLETE, participantAthleteIds: 'athlete-1' },
  { ...OPEN_EVENT, participantAthleteIds: undefined },
  { ...EXCLUSIVE_EVENT_OF_ATHLETE, cancelled: undefined },
  { ...OPEN_EVENT, cancelled: 'no' },
] as const;

/** An athlete on an event before any participation exists (joining, M7-D5). */
export const OPEN_EVENT_FOR_ATHLETE = {
  eventId: 'event-1',
  access: 'open',
  athleteId: 'athlete-1',
} as const;
export const EXCLUSIVE_EVENT_FOR_ATHLETE = {
  ...OPEN_EVENT_FOR_ATHLETE,
  eventId: 'event-2',
  access: 'exclusive',
} as const;

export const UNUSABLE_EVENT_ATHLETES = [
  undefined,
  null,
  {},
  42,
  { ...OPEN_EVENT_FOR_ATHLETE, eventId: '' },
  { ...OPEN_EVENT_FOR_ATHLETE, eventId: undefined },
  { ...OPEN_EVENT_FOR_ATHLETE, athleteId: '' },
  { ...OPEN_EVENT_FOR_ATHLETE, athleteId: undefined },
  { ...OPEN_EVENT_FOR_ATHLETE, access: 'public' },
  { ...OPEN_EVENT_FOR_ATHLETE, access: undefined },
] as const;

/** `athlete-1`'s participation in an exclusive event. */
export const PARTICIPATION = {
  participationId: 'participation-1',
  eventId: 'event-2',
  access: 'exclusive',
  athleteId: 'athlete-1',
} as const;

/** `athlete-2`'s participation in the same event. */
export const PARTICIPATION_OF_OTHER_ATHLETE = {
  ...PARTICIPATION,
  participationId: 'participation-2',
  athleteId: 'athlete-2',
} as const;

export const UNUSABLE_PARTICIPATIONS = [
  ...UNUSABLE_EVENT_ATHLETES,
  { ...PARTICIPATION, participationId: '' },
  { ...PARTICIPATION, participationId: undefined },
  { ...PARTICIPATION, eventId: '' },
  { ...PARTICIPATION, athleteId: '' },
  { ...PARTICIPATION, athleteId: undefined },
  { ...PARTICIPATION, access: 'closed' },
  { ...PARTICIPATION, access: undefined },
] as const;

/** Results of `athlete-1`'s participation, entered by the family or by staff (M7-D18). */
export const FAMILY_RESULT = { ...PARTICIPATION, enteredAs: 'family' } as const;
export const STAFF_RESULT = { ...PARTICIPATION, enteredAs: 'staff' } as const;

/** A result row whose author is missing or unknown: nobody may touch it. */
export const UNUSABLE_RESULTS = [
  ...UNUSABLE_PARTICIPATIONS,
  PARTICIPATION,
  { ...PARTICIPATION, enteredAs: undefined },
  { ...PARTICIPATION, enteredAs: '' },
  { ...PARTICIPATION, enteredAs: 'coach' },
  { ...FAMILY_RESULT, athleteId: '' },
  { ...STAFF_RESULT, participationId: '' },
] as const;

/** Manual personal marks of `athlete-1` (M7-D19). */
export const FAMILY_MARK = { athleteId: 'athlete-1', enteredAs: 'family' } as const;
export const STAFF_MARK = { athleteId: 'athlete-1', enteredAs: 'staff' } as const;

export const UNUSABLE_MARKS = [
  undefined,
  null,
  {},
  42,
  { athleteId: 'athlete-1' },
  { athleteId: 'athlete-1', enteredAs: '' },
  { athleteId: 'athlete-1', enteredAs: 'guardian' },
  { athleteId: '', enteredAs: 'family' },
  { enteredAs: 'staff' },
] as const;

/** The day of an event before its roll call exists (`attendance.open`). */
export const EVENT_DAY = { kind: 'event', eventId: 'event-1' } as const;

/** An event roll call (M7-D33). */
export const EVENT_SESSION = { kind: 'event', sessionId: 'session-5', eventId: 'event-1' } as const;

const actor = (roles: StoredRole[], derived: Partial<Actor['derived']> = {}): Actor => ({
  userId: ACTOR_USER_ID,
  personId: 'person-1',
  roles,
  derived: { athleteIds: [], guardianOfAthleteIds: [], ...derived },
});

/**
 * Actors with several roles at once. Roles add up and never subtract; a family relation never
 * widens a coach's reach over other athletes.
 */
export const COMBINED_ACTORS = {
  /** A coach of nobody who is a linked guardian of `athlete-2` only. */
  coachAndGuardianOfOther: actor(['coach'], { guardianOfAthleteIds: ['athlete-2'] }),
  /** A coach who coaches `athlete-1` and is also their linked guardian. */
  coachAndGuardianOfAthlete: actor(['coach'], {
    coachedAthleteIds: ['athlete-1'],
    guardianOfAthleteIds: ['athlete-1'],
  }),
  /** `athlete-1` who also holds the coach role (coaches nobody). */
  athleteAndCoach: actor(['coach'], { athleteIds: ['athlete-1'] }),
  /** `athlete-1` who also holds the management role. */
  athleteAndManagement: actor(['management'], { athleteIds: ['athlete-1'] }),
  /** `athlete-2` who is a linked guardian of `athlete-1` (an adult sibling, for example). */
  athleteAndGuardianOfAthlete: actor([], {
    athleteIds: ['athlete-2'],
    guardianOfAthleteIds: ['athlete-1'],
  }),
} as const satisfies Record<string, Actor>;
