import { getApiInventoryLowStockOptions } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import { PackageCheck } from 'lucide-react';
import { Link } from 'react-router';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Badge, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { useIsWide } from '@/lib/use-is-wide';
import { INVENTORY_LOW_STOCK_ERROR } from './labels';

function deficitLabel(deficit: number): string {
  return deficit === 1 ? 'Falta 1' : `Faltam ${deficit}`;
}

export function LowStockTab() {
  const isWide = useIsWide();
  const query = useQuery({
    ...getApiInventoryLowStockOptions(),
    retry: false,
  });

  if (query.isPending) return <LoadingNote />;
  if (query.isError) {
    return <RetryNote message={INVENTORY_LOW_STOCK_ERROR} onRetry={() => void query.refetch()} />;
  }

  const items = query.data.items;
  if (items.length === 0) {
    return (
      <EmptyState
        icon={PackageCheck}
        title="Nenhum item com estoque baixo."
        description="Os itens abaixo da quantidade mínima aparecem aqui."
      />
    );
  }

  if (!isWide) {
    return (
      <ul className="flex flex-col gap-3">
        {items.map((row) => (
          <li key={row.variantId}>
            <Card className="flex flex-col gap-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <Link
                  to={`/estoque/itens/${row.itemId}`}
                  className="flex min-h-11 items-center text-base font-semibold text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {row.itemName}
                </Link>
                <Badge tone="danger">{deficitLabel(row.deficit)}</Badge>
              </div>
              <p className="text-sm text-muted-foreground">
                {`${row.categoryName} · ${row.variantLabel}`}
              </p>
              <p className="text-sm">{`Atual: ${row.quantity} · Mínimo: ${row.minQuantity}`}</p>
            </Card>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full border-collapse text-left text-sm">
        <thead className="bg-muted text-muted-foreground">
          <tr>
            <th className="px-4 py-3 font-medium">Item</th>
            <th className="px-4 py-3 font-medium">Categoria</th>
            <th className="px-4 py-3 font-medium">Variação</th>
            <th className="px-4 py-3 font-medium">Atual</th>
            <th className="px-4 py-3 font-medium">Mínimo</th>
            <th className="px-4 py-3 font-medium">Déficit</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {items.map((row) => (
            <tr key={row.variantId}>
              <td className="px-4 py-3">
                <Link
                  to={`/estoque/itens/${row.itemId}`}
                  className="font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {row.itemName}
                </Link>
              </td>
              <td className="px-4 py-3 text-muted-foreground">{row.categoryName}</td>
              <td className="px-4 py-3">{row.variantLabel}</td>
              <td className="px-4 py-3 font-semibold text-danger">{row.quantity}</td>
              <td className="px-4 py-3">{row.minQuantity}</td>
              <td className="px-4 py-3">
                <Badge tone="danger">{deficitLabel(row.deficit)}</Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
