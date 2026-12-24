import {
  getApiInventoryItemsOptions,
  getApiInventoryMovementsInfiniteOptions,
  type StockMovement,
} from '@escolinha/api-client';
import {
  STOCK_MOVEMENT_KINDS,
  stockMovementKindLabels,
  stockMovementReasonLabels,
  type StockMovementKind,
} from '@escolinha/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ArrowLeftRight } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { CellLink, DataList, type DataColumn } from '@/components/ui/data-list';
import { ListEmptyState } from '@/components/ui/empty-state';
import { FilterBar, FilterField } from '@/components/ui/filter-bar';
import { PageToolbar } from '@/components/ui/page';
import { Select } from '@/components/ui/select';
import { Badge, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { formatDateTime } from '@/lib/format-date-time';
import { formatSignedDelta, INVENTORY_MOVEMENTS_ERROR } from './labels';

function movementColumns(withItem: boolean): DataColumn<StockMovement>[] {
  const item: DataColumn<StockMovement>[] = withItem
    ? [
        {
          key: 'item',
          label: 'Item',
          width: '1.2fr',
          slot: 'subtitle',
          title: (movement) => movement.itemName,
          render: (movement) => (
            <CellLink to={`/estoque/itens/${movement.itemId}`} className="font-medium">
              {movement.itemName}
            </CellLink>
          ),
        },
      ]
    : [];
  return [
    {
      key: 'date',
      label: 'Data',
      width: '8.5rem',
      render: (movement) => formatDateTime(movement.createdAt),
    },
    ...item,
    {
      key: 'variant',
      label: 'Variação',
      width: '0.9fr',
      render: (movement) => movement.variantLabel,
    },
    {
      key: 'kind',
      label: 'Tipo',
      width: '5.5rem',
      slot: 'badge',
      render: (movement) => (
        <Badge tone={movement.delta < 0 ? 'danger' : 'neutral'}>
          {stockMovementKindLabels[movement.kind]}
        </Badge>
      ),
    },
    {
      key: 'reason',
      label: 'Motivo',
      width: '1.1fr',
      render: (movement) => stockMovementReasonLabels[movement.reason],
    },
    {
      key: 'delta',
      label: 'Qtd.',
      width: '3.5rem',
      render: (movement) => (
        <span
          className={
            movement.delta < 0 ? 'font-semibold text-danger' : 'font-semibold text-success'
          }
        >
          {formatSignedDelta(movement.delta)}
        </span>
      ),
    },
    {
      key: 'balance',
      label: 'Saldo',
      width: '3.5rem',
      labelOnCard: true,
      render: (movement) => String(movement.quantityAfter),
    },
    {
      key: 'note',
      label: 'Observação',
      width: '1.2fr',
      title: (movement) => movement.note ?? undefined,
      render: (movement) => movement.note ?? '—',
    },
    {
      key: 'by',
      label: 'Por',
      width: '1fr',
      title: (movement) => movement.createdBy.name,
      render: (movement) => movement.createdBy.name,
    },
  ];
}

/**
 * Reusable stock movements ledger (M8-D17, §4.2).
 * When `fixedItemId` is provided, hides the item filter and scopes the ledger to that item.
 */
export function MovementsList({ fixedItemId }: { fixedItemId?: string }) {
  const [selectedItemId, setSelectedItemId] = useState(fixedItemId ?? '');
  const [kind, setKind] = useState<StockMovementKind | ''>('');

  const itemId = fixedItemId ?? selectedItemId;

  const itemsQuery = useQuery({
    ...getApiInventoryItemsOptions({ query: { active: 'all' } }),
    enabled: fixedItemId === undefined,
    retry: false,
  });

  const movementsQuery = useInfiniteQuery({
    ...getApiInventoryMovementsInfiniteOptions({
      query: {
        ...(itemId !== '' && { itemId }),
        ...(kind !== '' && { kind }),
      },
    }),
    initialPageParam: {},
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: false,
  });

  const rows = movementsQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const filtering = kind !== '' || (fixedItemId === undefined && selectedItemId !== '');
  const noResults =
    filtering && !movementsQuery.isPending && !movementsQuery.isError && rows.length === 0;

  function clearFilters() {
    setKind('');
    setSelectedItemId('');
  }

  const columns = movementColumns(fixedItemId === undefined);

  // On the page of one item this is a section: its filter goes with it.
  const filters = (
    <FilterBar
      activeCount={
        (kind !== '' ? 1 : 0) + (fixedItemId === undefined && selectedItemId !== '' ? 1 : 0)
      }
      hideClear={noResults}
      onClear={clearFilters}
    >
      {fixedItemId === undefined && (
        <FilterField label="Item" id="movements-item-filter">
          <Select
            id="movements-item-filter"
            value={selectedItemId}
            onChange={(e) => setSelectedItemId(e.target.value)}
          >
            <option value="">Todos os itens</option>
            {(itemsQuery.data ?? []).map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </FilterField>
      )}
      <FilterField label="Tipo" id="movements-kind-filter">
        <Select
          id="movements-kind-filter"
          value={kind}
          onChange={(e) => setKind(e.target.value as StockMovementKind | '')}
        >
          <option value="">Todos os tipos</option>
          {STOCK_MOVEMENT_KINDS.map((k) => (
            <option key={k} value={k}>
              {stockMovementKindLabels[k]}
            </option>
          ))}
        </Select>
      </FilterField>
    </FilterBar>
  );

  return (
    <div className="flex flex-1 flex-col gap-4">
      {fixedItemId === undefined ? <PageToolbar>{filters}</PageToolbar> : filters}

      {movementsQuery.isPending && <LoadingNote />}

      {movementsQuery.isError && (
        <RetryNote
          message={INVENTORY_MOVEMENTS_ERROR}
          onRetry={() => void movementsQuery.refetch()}
        />
      )}

      {!movementsQuery.isPending && !movementsQuery.isError && rows.length === 0 && (
        <ListEmptyState
          icon={ArrowLeftRight}
          title="Nenhuma movimentação registrada."
          description="Entradas, saídas, devoluções e ajustes do estoque aparecem aqui."
          hasActiveFilters={filtering}
          onClearFilters={clearFilters}
        />
      )}

      {!movementsQuery.isPending && !movementsQuery.isError && rows.length > 0 && (
        <>
          <DataList
            label="Movimentações do estoque"
            columns={columns}
            items={rows}
            getKey={(movement) => movement.id}
            getLabel={(movement) =>
              `${movement.itemName}, ${movement.variantLabel}, ${formatDateTime(movement.createdAt)}`
            }
          />

          {movementsQuery.hasNextPage && (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="secondary"
                disabled={movementsQuery.isFetchingNextPage}
                onClick={() => void movementsQuery.fetchNextPage()}
              >
                {movementsQuery.isFetchingNextPage ? 'Carregando…' : 'Carregar mais'}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function MovementsTab() {
  return <MovementsList />;
}
