import { isCoach, isStaff } from '../athlete-access.js';
import { isActorUser } from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';
import {
  isUsablePollResults,
  mayCastPollVote,
  reachesPost,
  staffOrCoachAuthor,
  type PollRef,
  type PollResultsRef,
  type PostRef,
} from '../feed-access.js';

const castVote: Rule<PollRef> = (actor, poll) => mayCastPollVote(actor, poll);

const readResults: Rule<PollResultsRef> = (actor, ref) => {
  if (!isUsablePollResults(ref) || !reachesPost(actor, ref)) return false;
  if (isStaff(actor)) return true;
  if (isCoach(actor) && isActorUser(actor, ref.authorUserId)) return true;
  return ref.actorHasVoted === true || ref.pollOpen === false;
};

const readVoters: Rule<PostRef> = (actor, post) => staffOrCoachAuthor(actor, post);

/**
 * Poll votes, results and voter names (M8 spec §4.1, M8-D11).
 *
 * - `cast`: a coach, athlete or guardian who reaches the open, non-deleted poll. Management-only
 *   and admin-only users cannot vote unless they also hold one of those roles.
 * - `readResults`: staff always; a coach who authored the poll always; any voter after voting;
 *   everyone who reaches the poll once it closes.
 * - `readVoters`: management and admin on any non-deleted poll; a coach on their own poll only;
 *   never an athlete or a guardian.
 */
export const pollVotesPolicy = definePolicy('pollVotes', {
  cast: castVote,
  readResults,
  readVoters,
});
