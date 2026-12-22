import { getApiInventoryLowStockOptions, type LowStockItem } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import { PackageCheck } from 'lucide-react';
import { DataList, type DataColumn } from '@/components/ui/data-list';
import { EmptyState } from '@/components/ui/empty-state';
import { Badge, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { INVENTORY_LOW_STOCK_ERROR } from './labels';

function deficitLabel(deficit: number): string {
  return deficit === 1 ? 'Falta 1' : `Faltam ${deficit}`;
}

type LowStockRow = LowStockItem;

const columns: DataColumn<LowStockRow>[] = [
  { key: 'item', label: 'Item', width: '1.4fr', render: (row) => row.itemName },
  {
    key: 'category',
    label: 'Categoria',
    width: '1.2fr',
    slot: 'subtitle',
    render: (row) => row.categoryName,
  },
  { key: 'variant', label: 'Variação', width: '1fr', render: (row) => row.variantLabel },
  {
    key: 'quantity',
    label: 'Atual',
    width: '4.5rem',
    labelOnCard: true,
    render: (row) => String(row.quantity),
  },
  {
    key: 'min',
    label: 'Mínimo',
    width: '4.5rem',
    labelOnCard: true,
    render: (row) => String(row.minQuantity),
  },
  {
    key: 'deficit',
    label: 'Déficit',
    width: '6.5rem',
    slot: 'badge',
    render: (row) => <Badge tone="danger">{deficitLabel(row.deficit)}</Badge>,
  },
];

export function LowStockTab() {
  const query = useQuery({
    ...getApiInventoryLowStockOptions(),
    retry: false,
  });

  if (query.isPending) return <LoadingNote />;
  if (query.isError) {
    return <RetryNote message={INVENTORY_LOW_STOCK_ERROR} onRetry={() => void query.refetch()} />;
  }

  return (
    <DataList
      label="Itens com estoque baixo"
      columns={columns}
      items={query.data.items}
      getKey={(row) => row.variantId}
      getLabel={(row) => `${row.itemName}, ${row.variantLabel}`}
      rowHref={(row) => `/estoque/itens/${row.itemId}`}
      empty={
        <EmptyState
          icon={PackageCheck}
          title="Nenhum item com estoque baixo."
          description="Os itens abaixo da quantidade mínima aparecem aqui."
        />
      }
    />
  );
}
