import {
  getApiCatalogsInventoryCategoriesOptions,
  getApiInventoryItemsOptions,
  type InventoryItem,
} from '@escolinha/api-client';
import { isLowStock } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { Package, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { ListEmptyState } from '@/components/ui/empty-state';
import { FilterBar, FilterField } from '@/components/ui/filter-bar';
import { Select } from '@/components/ui/select';
import { Badge, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { HeaderAction } from './header-action';
import { NewItemDialog } from './item-form-dialog';
import { INVENTORY_LOAD_ERROR } from './labels';

function groupByCategory(
  items: InventoryItem[],
): Array<{ categoryName: string; items: InventoryItem[] }> {
  const map = new Map<string, InventoryItem[]>();
  for (const item of items) {
    const group = map.get(item.categoryName);
    if (group) group.push(item);
    else map.set(item.categoryName, [item]);
  }
  return [...map.entries()].map(([categoryName, list]) => ({ categoryName, items: list }));
}

export function ItemsTab() {
  const [categoryId, setCategoryId] = useState('');
  const [onlyActive, setOnlyActive] = useState(true);
  const [creating, setCreating] = useState(false);

  const categories = useQuery({
    ...getApiCatalogsInventoryCategoriesOptions({ query: { includeInactive: 'true' } }),
    retry: false,
  });

  const itemsQuery = useQuery({
    ...getApiInventoryItemsOptions({
      query: {
        ...(categoryId !== '' && { categoryId }),
        active: onlyActive ? 'true' : 'all',
      },
    }),
    retry: false,
  });

  const groups = groupByCategory(itemsQuery.data ?? []);
  const filtering = categoryId !== '' || !onlyActive;

  function clearFilters() {
    setCategoryId('');
    setOnlyActive(true);
  }

  const newItemButton = (
    <Button type="button" onClick={() => setCreating(true)}>
      <Plus aria-hidden="true" className="size-4" />
      Novo item
    </Button>
  );

  return (
    <div className="flex flex-col gap-4">
      <HeaderAction>{newItemButton}</HeaderAction>

      <FilterBar
        activeCount={(categoryId !== '' ? 1 : 0) + (onlyActive ? 0 : 1)}
        hideClear={filtering && !itemsQuery.isPending && !itemsQuery.isError && groups.length === 0}
        onClear={clearFilters}
      >
        <FilterField
          label="Categoria"
          id="inventory-category-filter"
          className="md:w-64 md:flex-none"
        >
          <Select
            id="inventory-category-filter"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
          >
            <option value="">Todas as categorias</option>
            {(categories.data ?? []).map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.active ? cat.name : `${cat.name} (inativa)`}
              </option>
            ))}
          </Select>
        </FilterField>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-base font-medium md:min-h-control md:text-sm">
          <Checkbox checked={onlyActive} onCheckedChange={setOnlyActive} />
          <span>Só ativos</span>
        </label>
      </FilterBar>

      {itemsQuery.isPending && <LoadingNote />}

      {itemsQuery.isError && (
        <RetryNote message={INVENTORY_LOAD_ERROR} onRetry={() => void itemsQuery.refetch()} />
      )}

      {!itemsQuery.isPending && !itemsQuery.isError && groups.length === 0 && (
        <ListEmptyState
          icon={Package}
          title="Nenhum item cadastrado."
          description="Cadastre o primeiro item do estoque."
          hasActiveFilters={filtering}
          onClearFilters={clearFilters}
          action={newItemButton}
        />
      )}

      {!itemsQuery.isPending &&
        !itemsQuery.isError &&
        groups.map((group) => (
          <section key={group.categoryName} className="flex flex-col gap-2">
            <h2 className="text-base font-semibold text-foreground">{group.categoryName}</h2>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {group.items.map((item) => (
                <li key={item.id}>
                  <Card className="flex h-full flex-col gap-2 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <Link
                        to={`/estoque/itens/${item.id}`}
                        className="flex min-h-11 items-center text-base font-semibold text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {item.name}
                      </Link>
                      <div className="flex flex-wrap gap-1.5">
                        {item.loanable && <Badge tone="accent">Só empréstimo</Badge>}
                        {!item.active && <Badge>Inativo</Badge>}
                      </div>
                    </div>
                    {item.description && (
                      <p className="text-sm text-muted-foreground">{item.description}</p>
                    )}
                    <ul
                      aria-label={`Variações de ${item.name}`}
                      className="mt-1 flex flex-wrap gap-2"
                    >
                      {item.variants.map((variant) => {
                        const low = isLowStock(variant);
                        return (
                          <li
                            key={variant.id}
                            className="flex items-center gap-1.5 rounded-md border border-border bg-muted/50 px-2.5 py-1 text-sm"
                          >
                            <span className="font-medium">{variant.label}</span>
                            <span className={low ? 'font-semibold text-danger' : 'text-foreground'}>
                              {variant.quantity}
                            </span>
                            {low && <Badge tone="danger">Baixo</Badge>}
                            {!variant.active && <Badge>Inativa</Badge>}
                          </li>
                        );
                      })}
                    </ul>
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        ))}

      {creating && <NewItemDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
