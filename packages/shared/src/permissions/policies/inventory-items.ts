import { isStaff } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * Inventory items (M8 spec §4.1, M8-D16, M8-D20). Management and admin only; coaches, athletes
 * and guardians never see inventory.
 */
export const inventoryItemsPolicy = definePolicy('inventoryItems', {
  list: isStaff,
  read: isStaff,
  create: isStaff,
  update: isStaff,
  delete: isStaff,
  deactivate: isStaff,
  reactivate: isStaff,
});
