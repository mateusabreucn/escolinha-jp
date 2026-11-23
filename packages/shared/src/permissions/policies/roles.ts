import { definePolicy, type Rule } from '../define-policy.js';
import { hasRole, type StoredRole } from '../types.js';

interface RoleChange {
  role: StoredRole;
}

const isAdmin: Rule<RoleChange> = (actor) => hasRole(actor, 'admin');

/**
 * Granting and revoking one stored role, checked once per role a change adds or removes (the
 * `role.grant` and `role.revoke` audit entries). Admin only for every role (M3-D13).
 */
export const rolesPolicy = definePolicy('roles', {
  grant: isAdmin,
  revoke: isAdmin,
});
