import { getApiInventorySummaryOptions } from '@escolinha/api-client';
import { can } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { Package } from 'lucide-react';
import { Link } from 'react-router';
import { Card, CardTitle } from '@/components/ui/card';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';

const LOW_STOCK_TITLE = 'Estoque baixo';
const LOW_STOCK_LOAD_ERROR = 'Não foi possível carregar o resumo do estoque.';
const VIEW_LOW_STOCK_LABEL = 'Ver estoque baixo';

function lowStockDescription(count: number): string {
  return count === 1
    ? '1 tamanho está abaixo do mínimo.'
    : `${count} tamanhos estão abaixo do mínimo.`;
}

/**
 * Fetches inventory summary counts for management and admin only (`inventory.lowStock`, M8-D19).
 * Never issues a network request for coaches, athletes, or guardians.
 */
export function useLowStockSummary() {
  const { actor } = useCurrentActor();
  const canSeeLowStock = can(actor, 'inventory.lowStock');
  const query = useQuery({
    ...getApiInventorySummaryOptions(),
    enabled: canSeeLowStock,
  });
  return { canSeeLowStock, query };
}

/**
 * "Estoque baixo: N" card on Início (M8-D19). Shown only to management and admin, hidden when
 * there are no low-stock variants, and never requests the summary for other roles.
 */
export function LowStockHomeCard() {
  const { canSeeLowStock, query } = useLowStockSummary();

  if (!canSeeLowStock) return null;

  if (query.isPending) {
    return (
      <Card>
        <section aria-labelledby="home-low-stock" className="flex flex-col gap-2">
          <CardTitle id="home-low-stock">{LOW_STOCK_TITLE}</CardTitle>
          <LoadingNote />
        </section>
      </Card>
    );
  }

  if (query.isError) {
    return (
      <Card>
        <section aria-labelledby="home-low-stock" className="flex flex-col gap-2">
          <CardTitle id="home-low-stock">{LOW_STOCK_TITLE}</CardTitle>
          <RetryNote message={LOW_STOCK_LOAD_ERROR} onRetry={() => void query.refetch()} />
        </section>
      </Card>
    );
  }

  const count = query.data.lowStockCount;
  if (count === 0) return null;

  return (
    <Card>
      <section aria-labelledby="home-low-stock" className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Package aria-hidden="true" className="size-5 shrink-0 text-danger" />
          <CardTitle id="home-low-stock">{`${LOW_STOCK_TITLE}: ${count}`}</CardTitle>
        </div>
        <p className="text-sm text-muted-foreground">{lowStockDescription(count)}</p>
        <Link
          to="/estoque?aba=baixo"
          className="flex min-h-11 items-center self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {VIEW_LOW_STOCK_LABEL}
        </Link>
      </section>
    </Card>
  );
}
