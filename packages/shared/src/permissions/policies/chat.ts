import {
  athleteIdOf,
  coachesAthlete,
  isLinkedGuardian,
  isSelf,
  isStaff,
  staffFamilyOrCoachOfAthlete,
} from '../athlete-access.js';
import type { ChatMessageRef, ChatPostRef } from '../chat-access.js';
import { isActorUser } from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';

/**
 * The rule of the training comments (`feedbackComments.post`, DEV-172) on the athlete themself:
 * staff, the athlete's current coaches and the athlete; a linked guardian only while the athlete
 * has no active login. An unknown login state keeps the guardian read-only.
 */
const postMessage: Rule<ChatPostRef> = (actor, conversation) => {
  const athleteId = athleteIdOf(conversation);
  if (athleteId === null) return false;
  return (
    isStaff(actor) ||
    coachesAthlete(actor, athleteId) ||
    isSelf(actor, athleteId) ||
    (isLinkedGuardian(actor, athleteId) && conversation.athleteHasActiveLogin === false)
  );
};

/** The author, or admin and management, on a message that is known not to be deleted. */
const deleteMessage: Rule<ChatMessageRef> = (actor, resource) => {
  if (!staffFamilyOrCoachOfAthlete(actor, resource)) return false;
  const { message } = resource;
  if (typeof message?.authorUserId !== 'string' || message.authorUserId === '') return false;
  if (message.deleted !== false) return false;
  return isStaff(actor) || isActorUser(actor, message.authorUserId);
};

/**
 * The conversation of one athlete (DEV-351). It belongs to the athlete: there are no private
 * chats, so everyone below sees the same messages.
 *
 * - `read`: staff, the athlete, linked guardians and the coaches who coach the athlete now
 *   (M5-D1). A coach who stops coaching the athlete loses it at once.
 * - `post`: as `read`, but a guardian only while the athlete has no active login.
 * - `delete`: the author while they can still read the conversation; staff on any message.
 *
 * Trainings, answers and training comments shown in the conversation keep their own policies
 * (`athleteWeek`, `feedback`, `feedbackComments`).
 */
export const chatPolicy = definePolicy('chat', {
  read: staffFamilyOrCoachOfAthlete,
  post: postMessage,
  delete: deleteMessage,
});
