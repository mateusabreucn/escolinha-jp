import {
  getApiAthletesOptions,
  getApiInventoryItemsOptions,
  getApiLoansInfiniteOptions,
  type UniformLoan,
} from '@escolinha/api-client';
import { loanClosed, localDay } from '@escolinha/shared';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Plus, Shirt } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ListEmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { FilterBar, FilterField } from '@/components/ui/filter-bar';
import { Select } from '@/components/ui/select';
import { Badge, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { formatDay } from '@/lib/format-day';
import { useIsWide } from '@/lib/use-is-wide';
import {
  INVENTORY_LOANS_ERROR,
  formatDaysSinceLent,
  loanProgressText,
  loanStatusInfo,
} from './labels';
import { HeaderAction } from './header-action';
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

/**
 * `/estoque?aba=emprestimos` — staff uniform loans list (M8-D18, §4.2).
 * Lists open loans first, oldest first, with filters by status, athlete, and item,
 * plus "Emprestar", "Devolver", and "Perdido" actions.
 */
export function LoansTab() {
  const isWide = useIsWide();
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

  const lendButton = (
    <Button type="button" onClick={() => setLendOpen(true)}>
      <Plus aria-hidden="true" className="size-4" />
      Emprestar
    </Button>
  );

  return (
    <div className="flex flex-col gap-4">
      <HeaderAction>{lendButton}</HeaderAction>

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
          <Select id="loans-item-filter" value={itemId} onChange={(e) => setItemId(e.target.value)}>
            <option value="">Todos os itens</option>
            {loanableItems.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </FilterField>
      </FilterBar>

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
          description="Quando um uniforme for emprestado a um atleta, ele aparece aqui."
          hasActiveFilters={filtering}
          onClearFilters={clearFilters}
          action={lendButton}
        />
      )}

      {!loansQuery.isPending && !loansQuery.isError && rows.length > 0 && (
        <>
          {!isWide ? (
            <ul className="flex flex-col gap-3">
              {rows.map((loan) => {
                const closed = loanClosed(loan);
                const statusInfo = loanStatusInfo(loan);
                return (
                  <li key={loan.id}>
                    <Card className="flex flex-col gap-2.5 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            to={`/atletas/${loan.athleteId}`}
                            className="font-semibold text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                          >
                            {loan.athleteName}
                          </Link>
                          {loan.athleteInactive && <Badge tone="danger">Atleta inativo</Badge>}
                        </div>
                        <Badge tone={statusInfo.tone}>{statusInfo.label}</Badge>
                      </div>

                      <p className="text-sm">
                        <Link
                          to={`/estoque/itens/${loan.itemId}`}
                          className="font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          {loan.itemName}
                        </Link>
                        {` · ${loan.variantLabel} · ${loanProgressText(loan)}`}
                      </p>

                      <p className="text-xs text-muted-foreground">
                        {`Entregue em ${formatDay(localDay(new Date(loan.lentAt)))} · ${formatDaysSinceLent(loan.lentAt)}`}
                      </p>

                      {loan.note && <p className="text-sm text-muted-foreground">{loan.note}</p>}

                      {!closed && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <Button type="button" onClick={() => setReturningLoan(loan)}>
                            Devolver
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => setLostLoan(loan)}
                          >
                            Perdido
                          </Button>
                        </div>
                      )}
                    </Card>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-muted text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Atleta</th>
                    <th className="px-4 py-3 font-medium">Item / tamanho</th>
                    <th className="px-4 py-3 font-medium">Quantidade</th>
                    <th className="px-4 py-3 font-medium">Entrega</th>
                    <th className="px-4 py-3 font-medium">Situação</th>
                    <th className="px-4 py-3 font-medium">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((loan) => {
                    const closed = loanClosed(loan);
                    const statusInfo = loanStatusInfo(loan);
                    return (
                      <tr key={loan.id}>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              to={`/atletas/${loan.athleteId}`}
                              className="font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                            >
                              {loan.athleteName}
                            </Link>
                            {loan.athleteInactive && <Badge tone="danger">Atleta inativo</Badge>}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <Link
                            to={`/estoque/itens/${loan.itemId}`}
                            className="font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                          >
                            {loan.itemName}
                          </Link>
                          {` · ${loan.variantLabel}`}
                          {loan.note && (
                            <p className="text-xs text-muted-foreground">{loan.note}</p>
                          )}
                        </td>
                        <td className="px-4 py-3">{loanProgressText(loan)}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                          <div>{formatDay(localDay(new Date(loan.lentAt)))}</div>
                          <div className="text-xs">{formatDaysSinceLent(loan.lentAt)}</div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={statusInfo.tone}>{statusInfo.label}</Badge>
                        </td>
                        <td className="px-4 py-3">
                          {!closed ? (
                            <div className="flex flex-wrap gap-2">
                              <Button type="button" onClick={() => setReturningLoan(loan)}>
                                Devolver
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                onClick={() => setLostLoan(loan)}
                              >
                                Perdido
                              </Button>
                            </div>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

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
