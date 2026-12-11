import { getApiInventorySummaryOptions } from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';

/**
 * Low-stock variants count for the "Estoque" nav badge (M8-D19, M8-D20).
 * Zero, with no request, for anyone without `inventory.lowStock` (coaches, athletes, guardians).
 */
export function useLowStockCount(actor: Actor | null): number {
  const query = useQuery({
    ...getApiInventorySummaryOptions(),
    enabled: can(actor, 'inventory.lowStock'),
    retry: false,
    refetchOnWindowFocus: true,
  });
  return query.data?.lowStockCount ?? 0;
}
