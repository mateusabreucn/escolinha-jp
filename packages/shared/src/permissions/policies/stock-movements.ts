import { isStaff } from '../athlete-access.js';
import { definePolicy } from '../define-policy.js';

/**
 * Append-only stock movements ledger (M8 spec §4.1, M8-D17, M8-D20). Management and admin only;
 * coaches, athletes and guardians never see or record movements.
 */
export const stockMovementsPolicy = definePolicy('stockMovements', {
  record: isStaff,
  list: isStaff,
});
