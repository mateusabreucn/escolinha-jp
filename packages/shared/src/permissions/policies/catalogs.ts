import { isStaff } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * Categories, levels, modalities, disciplines, document types and locations (M4 spec §4.2).
 *
 * - `read`: any session, whatever its roles; `can()` already denies a missing actor. Inactive
 *   rows are a `manage` view.
 * - `manage`: create, edit, deactivate, reactivate, and list inactive rows. Staff only.
 */
export const catalogsPolicy = definePolicy('catalogs', {
  read: () => true,
  manage: isStaff,
});
