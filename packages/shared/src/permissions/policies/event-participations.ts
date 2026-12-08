import { isStaff } from '../athlete-access.js';
import { isFamilyOf } from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';
import {
  isEventStaff,
  isUsableEvent,
  isUsableEventAthlete,
  isUsableParticipation,
  rsvpAnswersAs,
  type EventAthleteRef,
  type EventRef,
  type ParticipationRef,
} from '../event-access.js';

/** Management, admin and any coach, on any usable event (M7-D3). */
const eventStaffOnEvent: Rule<EventRef> = (actor, event) =>
  isUsableEvent(event) && isEventStaff(actor);

/** Management, admin and any coach, on any usable participation (M7-D3, D9). */
const eventStaffOnParticipation: Rule<ParticipationRef> = (actor, participation) =>
  isUsableParticipation(participation) && isEventStaff(actor);

/** The checklist: management and admin only; the coach role never grants it (M7-D10, G). */
const readChecklist: Rule<EventRef> = (actor, event) => isUsableEvent(event) && isStaff(actor);

/** The athlete or a linked guardian, on an open event only (M7-D5). Staff convoke instead. */
const join: Rule<EventAthleteRef> = (actor, target) =>
  isUsableEventAthlete(target) && target.access === 'open' && isFamilyOf(actor, target);

/** Staff and any coach on behalf, the family on their own (M7-D7). */
const rsvp: Rule<ParticipationRef> = (actor, participation) =>
  rsvpAnswersAs(actor, participation) !== null;

/**
 * Participations (M7 spec §4.1).
 *
 * - `convoke` (`EventRef`), `remove`, `setDisciplines` (`ParticipationRef`), `readList`
 *   (`EventRef`: names, category, RSVP, disciplines): management, admin and any coach.
 * - `readChecklist` (`EventRef`: documents, CBAt warnings, authorizations): management and admin.
 *   Never a coach.
 * - `join` (`EventAthleteRef`): the athlete or a linked guardian, open events only.
 * - `rsvp` (`ParticipationRef`): staff and any coach on behalf, the athlete or a linked guardian
 *   on their own. When each may answer is `rsvpProblem`, fed by `rsvpAnswersAs`.
 */
export const eventParticipationsPolicy = definePolicy('eventParticipations', {
  convoke: eventStaffOnEvent,
  remove: eventStaffOnParticipation,
  setDisciplines: eventStaffOnParticipation,
  join,
  readList: eventStaffOnEvent,
  readChecklist,
  rsvp,
});
