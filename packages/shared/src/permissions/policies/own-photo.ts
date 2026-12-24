import { definePolicy } from '../define-policy.js';
import type { Actor } from '../types.js';

/** Whose photo the request touches: the signed-in user's own person, never one from the request. */
interface PhotoOwner {
  personId: string;
}

// The resource is typed, but a JavaScript caller can still pass nothing: deny then.
const isOwn = (actor: Actor, owner: PhotoOwner) =>
  typeof owner?.personId === 'string' && owner.personId !== '' && owner.personId === actor.personId;

/**
 * "Minha conta" (DEV-356): every signed-in user reads, sends and removes their own photo, whatever
 * their roles. Nobody, admin included, reaches another person's photo through this policy; an
 * athlete's photo is opened to others by `athletes.read` and `athletes.updatePhoto` only.
 */
export const ownPhotoPolicy = definePolicy('ownPhoto', {
  read: isOwn,
  update: isOwn,
  remove: isOwn,
});
