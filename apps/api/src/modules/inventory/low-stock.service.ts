import { can, type Actor } from '@escolinha/shared';
import type { Db } from '../../db/client.js';
import { forbidden } from '../../http/errors.js';
import type { InventorySummaryDto, LowStockListResponse } from './inventory.schemas.js';
import { getInventorySummaryCounts, listLowStockVariants } from './low-stock.repository.js';

/**
 * Lists all active variants of active items below their minimum quantity, largest deficit first,
 * along with the total count (`GET /inventory/low-stock`, M8-D19, M8-D20).
 */
export async function listLowStock(db: Db, actor: Actor): Promise<LowStockListResponse> {
  if (!can(actor, 'inventory.lowStock')) throw forbidden();

  const items = await listLowStockVariants(db);
  return {
    items,
    count: items.length,
  };
}

/**
 * Returns inventory summary counts for the panel navigation badge and home card
 * (`GET /inventory/summary`, M8-D19, M8-D20).
 */
export async function getInventorySummary(db: Db, actor: Actor): Promise<InventorySummaryDto> {
  if (!can(actor, 'inventory.lowStock')) throw forbidden();

  return getInventorySummaryCounts(db);
}
