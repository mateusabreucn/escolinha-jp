import { definePolicy } from '../define-policy.js';
import type { Actor } from '../types.js';

/** Whose password the request changes: the signed-in user's own id, never one from the request. */
interface PasswordOwner {
  userId: string;
}

// The resource is typed, but a JavaScript caller can still pass nothing: deny then.
const isOwn = (actor: Actor, owner: PasswordOwner) =>
  typeof owner?.userId === 'string' && owner.userId !== '' && owner.userId === actor.userId;

/**
 * "Minha conta": every signed-in user changes their own password, whatever their roles. Nobody,
 * admin included, sets another user's password; that only happens through a reset link.
 */
export const passwordsPolicy = definePolicy('passwords', {
  change: isOwn,
});
