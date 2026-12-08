import { isLinkedGuardian, isStaff } from '../athlete-access.js';
import { isFamilyOf } from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';
import { isUsableParticipation, type ParticipationRef } from '../event-access.js';

/** Management, admin or a linked guardian; never the athlete themself, never a coach (M7-D11). */
const upload: Rule<ParticipationRef> = (actor, participation) =>
  isUsableParticipation(participation) &&
  (isStaff(actor) || isLinkedGuardian(actor, participation.athleteId));

/** Management, admin, the athlete and linked guardians. Never a coach (M7-D11, G). */
const read: Rule<ParticipationRef> = (actor, participation) =>
  isUsableParticipation(participation) && (isStaff(actor) || isFamilyOf(actor, participation));

const review: Rule<ParticipationRef> = (actor, participation) =>
  isUsableParticipation(participation) && isStaff(actor);

/**
 * Travel authorizations of a participation (M7 spec §4.1, M7-D11). Every rule takes the loaded
 * participation. Whether one is required, and the version rules, are the service's (409s).
 *
 * - `upload`: management, admin, a linked guardian (403 `travel_authorization_guardian_only` for
 *   the athlete and for a coach who reads the event).
 * - `read` (file, versions, status): management, admin, the athlete, linked guardians.
 * - `review`: management and admin.
 * - `reviewQueue`: the pending authorizations of every event; management and admin, no resource.
 */
export const travelAuthorizationsPolicy = definePolicy('travelAuthorizations', {
  upload,
  read,
  review,
  reviewQueue: isStaff,
});
