import { definePolicy } from '../define-policy.js';
import type { Actor } from '../types.js';

/** Whose sessions the request touches: the session row's `userId`, never an id from the URL. */
interface SessionOwner {
  userId: string;
}

// The resource is typed, but a JavaScript caller can still pass nothing: deny then.
const isOwn = (actor: Actor, owner: SessionOwner) =>
  typeof owner?.userId === 'string' && owner.userId !== '' && owner.userId === actor.userId;

/**
 * "Minha conta": every signed-in user lists and revokes their own sessions, whatever their
 * roles. Nobody, admin included, revokes another user's session through this policy; ending
 * someone else's sessions happens only inside deactivation and password reset.
 */
export const sessionsPolicy = definePolicy('sessions', {
  list: isOwn,
  revoke: isOwn,
});
