import { reachesThread, type FeedbackRef } from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';

const inThread: Rule<FeedbackRef> = (actor, feedback) => reachesThread(actor, feedback);

/**
 * The comment thread under a sent answer (M5-D12). The resource is the loaded answer with its
 * athlete and assignment; it exists only once the answer is sent.
 *
 * - `read`, `post`: the assignment's managers (M5-D8) and the athlete's family.
 *
 * Comments are write-once for now: editing and deleting them is deferred (Mateus, 2026-12-02).
 */
export const feedbackCommentsPolicy = definePolicy('feedbackComments', {
  read: inThread,
  post: inThread,
});
