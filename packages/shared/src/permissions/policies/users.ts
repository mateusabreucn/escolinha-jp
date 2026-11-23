import { definePolicy } from '../define-policy.js';
import { hasRole, type Actor } from '../types.js';

const isAdmin = (actor: Actor) => hasRole(actor, 'admin');

/**
 * Users administration: admin only (M3-D13). `invite` covers creating a user and resending an
 * invite. The self and last-admin guards of M3-D13 need the database and live in the users
 * service.
 */
export const usersPolicy = definePolicy('users', {
  list: isAdmin,
  invite: isAdmin,
  update: isAdmin,
  setRoles: isAdmin,
  deactivate: isAdmin,
  reactivate: isAdmin,
});
