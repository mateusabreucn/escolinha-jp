import {
  getApiInventoryItemsOptions,
  getApiInventoryMovementsInfiniteOptions,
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
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ListEmptyState } from '@/components/ui/empty-state';
import { FilterBar, FilterField } from '@/components/ui/filter-bar';
import { Select } from '@/components/ui/select';
import { Badge, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { formatDateTime } from '@/lib/format-date-time';
import { useIsWide } from '@/lib/use-is-wide';
import { formatSignedDelta, INVENTORY_MOVEMENTS_ERROR } from './labels';

/**
 * Reusable stock movements ledger (M8-D17, §4.2).
 * When `fixedItemId` is provided, hides the item filter and scopes the ledger to that item.
 */
export function MovementsList({ fixedItemId }: { fixedItemId?: string }) {
  const isWide = useIsWide();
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

  return (
    <div className="flex flex-col gap-4">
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
          {!isWide ? (
            <ul className="flex flex-col gap-3">
              {rows.map((movement) => (
                <li key={movement.id}>
                  <Card className="flex flex-col gap-1.5 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge tone={movement.delta < 0 ? 'danger' : 'neutral'}>
                          {stockMovementKindLabels[movement.kind]}
                        </Badge>
                        <span className="text-sm font-medium">
                          {stockMovementReasonLabels[movement.reason]}
                        </span>
                      </div>
                      <span
                        className={
                          movement.delta < 0
                            ? 'text-base font-semibold text-danger'
                            : 'text-base font-semibold text-success'
                        }
                      >
                        {formatSignedDelta(movement.delta)}
                      </span>
                    </div>
                    <p className="text-sm">
                      {fixedItemId === undefined ? (
                        <Link
                          to={`/estoque/itens/${movement.itemId}`}
                          className="font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          {movement.itemName}
                        </Link>
                      ) : (
                        <span className="font-medium">{movement.itemName}</span>
                      )}
                      {` · ${movement.variantLabel} · Saldo: ${movement.quantityAfter}`}
                    </p>
                    {movement.note && (
                      <p className="text-sm text-muted-foreground">{movement.note}</p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {`${formatDateTime(movement.createdAt)} · ${movement.createdBy.name}`}
                    </p>
                  </Card>
                </li>
              ))}
            </ul>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-muted text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Data</th>
                    {fixedItemId === undefined && <th className="px-4 py-3 font-medium">Item</th>}
                    <th className="px-4 py-3 font-medium">Variação</th>
                    <th className="px-4 py-3 font-medium">Tipo</th>
                    <th className="px-4 py-3 font-medium">Motivo</th>
                    <th className="px-4 py-3 font-medium">Qtd.</th>
                    <th className="px-4 py-3 font-medium">Saldo</th>
                    <th className="px-4 py-3 font-medium">Observação</th>
                    <th className="px-4 py-3 font-medium">Por</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((movement) => (
                    <tr key={movement.id}>
                      <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                        {formatDateTime(movement.createdAt)}
                      </td>
                      {fixedItemId === undefined && (
                        <td className="px-4 py-3">
                          <Link
                            to={`/estoque/itens/${movement.itemId}`}
                            className="font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                          >
                            {movement.itemName}
                          </Link>
                        </td>
                      )}
                      <td className="px-4 py-3">{movement.variantLabel}</td>
                      <td className="px-4 py-3">
                        <Badge tone={movement.delta < 0 ? 'danger' : 'neutral'}>
                          {stockMovementKindLabels[movement.kind]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">{stockMovementReasonLabels[movement.reason]}</td>
                      <td
                        className={
                          movement.delta < 0
                            ? 'px-4 py-3 font-semibold text-danger'
                            : 'px-4 py-3 font-semibold text-success'
                        }
                      >
                        {formatSignedDelta(movement.delta)}
                      </td>
                      <td className="px-4 py-3">{movement.quantityAfter}</td>
                      <td className="px-4 py-3 text-muted-foreground">{movement.note ?? '—'}</td>
                      <td className="px-4 py-3 text-muted-foreground">{movement.createdBy.name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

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
