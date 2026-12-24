import {
  getApiAthletesOptions,
  getApiInventoryItemsOptions,
  getApiLoansInfiniteOptions,
  type UniformLoan,
} from '@escolinha/api-client';
import { loanClosed, localDay } from '@escolinha/shared';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { PackageX, Plus, Shirt, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { CellLink, DataList, RowAction, RowLink, type DataColumn } from '@/components/ui/data-list';
import { ListEmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { FilterBar, FilterField } from '@/components/ui/filter-bar';
import { PageActions, PageToolbar } from '@/components/ui/page';
import { Select } from '@/components/ui/select';
import { StatusBadge, type BadgeStatus } from '@/components/ui/status-badge';
import { Badge, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { formatDay } from '@/lib/format-day';
import {
  INVENTORY_LOANS_ERROR,
  formatDaysSinceLent,
  loanProgressText,
  loanStatusInfo,
} from './labels';
import { LendDialog, MarkLostLoanDialog, ReturnLoanDialog } from './loan-dialogs';

type LoanStatusFilter = 'open' | 'all';

function useDebounced(value: string, delayMs: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

const statusBadge: Record<ReturnType<typeof loanStatusInfo>['tone'], BadgeStatus> = {
  accent: 'attention',
  danger: 'danger',
  neutral: 'inactive',
};

const columns: DataColumn<UniformLoan>[] = [
  {
    key: 'athlete',
    label: 'Atleta',
    width: '1.3fr',
    title: (loan) => loan.athleteName,
    render: (loan) => (
      <span className="flex min-w-0 flex-wrap items-center gap-1.5">
        <RowLink
          to={`/atletas/${loan.athleteId}`}
          className="min-w-0 break-words font-medium underline cut-cells:truncate"
        >
          {loan.athleteName}
        </RowLink>
        {loan.athleteInactive && <Badge tone="danger">Atleta inativo</Badge>}
      </span>
    ),
  },
  {
    key: 'item',
    label: 'Item / tamanho',
    width: '1.5fr',
    slot: 'subtitle',
    render: (loan) => (
      <span className="flex min-w-0 flex-col">
        <span>
          <CellLink to={`/estoque/itens/${loan.itemId}`} className="font-medium">
            {loan.itemName}
          </CellLink>
          {` · ${loan.variantLabel}`}
        </span>
        {loan.note && <span className="text-xs text-muted-foreground">{loan.note}</span>}
      </span>
    ),
  },
  {
    key: 'quantity',
    label: 'Quantidade',
    width: '1fr',
    render: (loan) => loanProgressText(loan),
  },
  {
    key: 'lentAt',
    label: 'Entrega',
    width: '1.1fr',
    render: (loan) =>
      `${formatDay(localDay(new Date(loan.lentAt)))} · ${formatDaysSinceLent(loan.lentAt)}`,
    wrap: true,
  },
  {
    key: 'status',
    label: 'Situação',
    width: '6.5rem',
    slot: 'badge',
    render: (loan) => {
      const info = loanStatusInfo(loan);
      return <StatusBadge status={statusBadge[info.tone]}>{info.label}</StatusBadge>;
    },
  },
];

/**
 * `/estoque?aba=emprestimos` — staff uniform loans list (M8-D18, §4.2).
 * Lists open loans first, oldest first, with filters by status, athlete, and item,
 * plus "Emprestar", "Devolver", and "Perdido" actions.
 */
export function LoansTab() {
  const [status, setStatus] = useState<LoanStatusFilter>('open');
  const [athleteSearch, setAthleteSearch] = useState('');
  const athleteTerm = useDebounced(athleteSearch.trim(), 200);
  const [selectedAthlete, setSelectedAthlete] = useState<{ id: string; fullName: string } | null>(
    null,
  );
  const [itemId, setItemId] = useState('');
  const [lendOpen, setLendOpen] = useState(false);
  const [returningLoan, setReturningLoan] = useState<UniformLoan | null>(null);
  const [lostLoan, setLostLoan] = useState<UniformLoan | null>(null);

  const athleteId = selectedAthlete?.id ?? '';

  const athletesQuery = useQuery({
    ...getApiAthletesOptions({
      query: {
        page: 1,
        pageSize: 100,
        ...(athleteTerm !== '' && { search: athleteTerm }),
      },
    }),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const itemsQuery = useQuery({
    ...getApiInventoryItemsOptions({ query: { active: 'all' } }),
    retry: false,
  });

  const loansQuery = useInfiniteQuery({
    ...getApiLoansInfiniteOptions({
      query: {
        status,
        ...(athleteId !== '' && { athleteId }),
        ...(itemId !== '' && { itemId }),
      },
    }),
    initialPageParam: {},
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: false,
  });

  const fetchedAthletes = athletesQuery.data?.athletes ?? [];
  const athletes =
    selectedAthlete !== null && !fetchedAthletes.some((a) => a.id === selectedAthlete.id)
      ? [selectedAthlete, ...fetchedAthletes]
      : fetchedAthletes;
  const loanableItems = (itemsQuery.data ?? []).filter((item) => item.loanable);
  const rows = loansQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const filtering = athleteId !== '' || itemId !== '' || athleteSearch !== '';

  function clearFilters() {
    setStatus('open');
    setAthleteSearch('');
    setSelectedAthlete(null);
    setItemId('');
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <PageActions>
        <Button type="button" onClick={() => setLendOpen(true)}>
          <Plus aria-hidden="true" className="size-4" />
          Emprestar
        </Button>
      </PageActions>

      <PageToolbar>
        <FilterBar
          search={
            <FilterField label="Buscar atleta por nome" id="loans-athlete-search">
              <Input
                id="loans-athlete-search"
                type="search"
                autoComplete="off"
                maxLength={120}
                placeholder="Filtrar atletas"
                value={athleteSearch}
                onChange={(e) => setAthleteSearch(e.target.value)}
                onClear={() => setAthleteSearch('')}
              />
            </FilterField>
          }
          activeCount={
            (status !== 'open' ? 1 : 0) + (athleteId !== '' ? 1 : 0) + (itemId !== '' ? 1 : 0)
          }
          searchActive={athleteSearch !== ''}
          hideClear={filtering && !loansQuery.isPending && !loansQuery.isError && rows.length === 0}
          onClear={clearFilters}
        >
          <FilterField label="Situação" id="loans-status-filter">
            <Select
              id="loans-status-filter"
              value={status}
              onChange={(e) => setStatus(e.target.value as LoanStatusFilter)}
            >
              <option value="open">Em aberto</option>
              <option value="all">Todos</option>
            </Select>
          </FilterField>
          <FilterField label="Atleta" id="loans-athlete-filter">
            <Select
              id="loans-athlete-filter"
              value={athleteId}
              onChange={(e) => {
                const nextId = e.target.value;
                const found = athletes.find((a) => a.id === nextId);
                setSelectedAthlete(found ? { id: found.id, fullName: found.fullName } : null);
              }}
            >
              <option value="">Todos os atletas</option>
              {athletes.map((athlete) => (
                <option key={athlete.id} value={athlete.id}>
                  {athlete.fullName}
                </option>
              ))}
            </Select>
          </FilterField>
          <FilterField label="Item" id="loans-item-filter">
            <Select
              id="loans-item-filter"
              value={itemId}
              onChange={(e) => setItemId(e.target.value)}
            >
              <option value="">Todos os itens</option>
              {loanableItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </FilterField>
        </FilterBar>
      </PageToolbar>

      {loansQuery.isPending && <LoadingNote />}

      {loansQuery.isError && (
        <RetryNote message={INVENTORY_LOANS_ERROR} onRetry={() => void loansQuery.refetch()} />
      )}

      {!loansQuery.isPending && !loansQuery.isError && rows.length === 0 && (
        <ListEmptyState
          icon={Shirt}
          title={
            status === 'open' ? 'Nenhum empréstimo em aberto.' : 'Nenhum empréstimo registrado.'
          }
          description="Registre a entrega de um uniforme em “Emprestar”, no alto da página."
          hasActiveFilters={filtering}
          onClearFilters={clearFilters}
        />
      )}

      {!loansQuery.isPending && !loansQuery.isError && rows.length > 0 && (
        <>
          <DataList
            label="Empréstimos"
            columns={columns}
            items={rows}
            getKey={(loan) => loan.id}
            getLabel={(loan) => `${loan.athleteName}: ${loan.itemName}, ${loan.variantLabel}`}
            actions={(loan) =>
              loanClosed(loan) ? null : (
                <>
                  <RowAction
                    label="Devolver"
                    ariaLabel={`Devolver ${loan.itemName} de ${loan.athleteName}`}
                    icon={Undo2}
                    variant="primary"
                    onClick={() => setReturningLoan(loan)}
                  />
                  <RowAction
                    label="Perdido"
                    ariaLabel={`Marcar como perdido: ${loan.itemName} de ${loan.athleteName}`}
                    icon={PackageX}
                    onClick={() => setLostLoan(loan)}
                  />
                </>
              )
            }
            actionsWidth="6rem"
          />

          {loansQuery.hasNextPage && (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="secondary"
                disabled={loansQuery.isFetchingNextPage}
                onClick={() => void loansQuery.fetchNextPage()}
              >
                {loansQuery.isFetchingNextPage ? 'Carregando…' : 'Carregar mais'}
              </Button>
            </div>
          )}
        </>
      )}

      {lendOpen && <LendDialog onClose={() => setLendOpen(false)} />}
      {returningLoan && (
        <ReturnLoanDialog loan={returningLoan} onClose={() => setReturningLoan(null)} />
      )}
      {lostLoan && <MarkLostLoanDialog loan={lostLoan} onClose={() => setLostLoan(null)} />}
    </div>
  );
}
