import { isStaff } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * Inventory overview actions (`GET /inventory/low-stock`, M8 spec §4.1, M8-D19, M8-D20).
 * Management and admin only.
 */
export const inventoryPolicy = definePolicy('inventory', {
  lowStock: isStaff,
});
