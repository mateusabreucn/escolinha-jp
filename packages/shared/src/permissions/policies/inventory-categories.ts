import { isStaff } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * Inventory categories catalog (M8 spec §4.1, M8-D20, M8-D22). Management and admin only; coaches,
 * athletes and guardians never see inventory.
 */
export const inventoryCategoriesPolicy = definePolicy('inventoryCategories', {
  list: isStaff,
  create: isStaff,
  update: isStaff,
  deactivate: isStaff,
  reactivate: isStaff,
});
