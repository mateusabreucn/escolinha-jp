import { getApiEnrollmentsOptions } from '@escolinha/api-client';
import { can } from '@escolinha/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ClipboardList } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ListEmptyState } from '@/components/ui/empty-state';
import { FilterBar, FilterField } from '@/components/ui/filter-bar';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { cn } from '@/lib/utils';
import { CopyEnrollmentLink } from './copy-enrollment-link';
import { EnrollmentCard } from './enrollment-card';
import { useModalityOptions } from './use-modality-options';
import { ENROLLMENT_STATUSES, emptyLabels, tabLabels, type EnrollmentStatus } from './labels';

const NO_ACCESS = 'Você não tem permissão para ver esta página.';
const PAGE_SIZE = 25;

function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

function Queue() {
  const [status, setStatus] = useState<EnrollmentStatus>('pending');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const term = useDebounced(search.trim(), 300);
  const catalog = useModalityOptions();
  const names = new Map(catalog.rows.map((row) => [row.id, row.name]));

  const list = useQuery({
    ...getApiEnrollmentsOptions({
      query: { status, page, pageSize: PAGE_SIZE, ...(term !== '' && { search: term }) },
    }),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE_SIZE));

  function clearSearch() {
    setSearch('');
    setPage(1);
  }

  let body: ReactNode;
  if (list.isError) {
    const apiError = readApiError(list.error);
    body =
      apiError?.code === 'forbidden' ? (
        <p>{apiError.message}</p>
      ) : (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p>Não foi possível carregar as inscrições.</p>
          <Button type="button" variant="secondary" onClick={() => void list.refetch()}>
            Tentar novamente
          </Button>
        </div>
      );
  } else if (list.isPending) {
    body = (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    );
  } else if (list.data.enrollments.length === 0) {
    body = (
      <ListEmptyState
        icon={ClipboardList}
        title={emptyLabels[status]}
        description="Novas inscrições aparecem aqui quando alguém preencher o formulário público."
        hasActiveFilters={term !== ''}
        onClearFilters={clearSearch}
      />
    );
  } else {
    body = (
      <>
        <ul
          aria-label="Inscrições"
          className={cn(
            'grid grid-cols-1 gap-3 md:grid-cols-2',
            list.isPlaceholderData && 'opacity-60',
          )}
        >
          {list.data.enrollments.map((enrollment) => (
            <EnrollmentCard
              key={enrollment.id}
              enrollment={enrollment}
              modalityNames={
                catalog.query.isSuccess
                  ? enrollment.modalityIds.flatMap((id) => names.get(id) ?? [])
                  : null
              }
            />
          ))}
        </ul>
        {pages > 1 && (
          <nav aria-label="Páginas" className="flex items-center justify-between gap-3">
            <Button
              type="button"
              variant="secondary"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              Anterior
            </Button>
            <p className="text-sm text-muted-foreground">
              Página {page} de {pages}
            </p>
            <Button
              type="button"
              variant="secondary"
              disabled={page >= pages}
              onClick={() => setPage(page + 1)}
            >
              Próxima
            </Button>
          </nav>
        )}
      </>
    );
  }

  return (
    <>
      <div role="tablist" aria-label="Situação" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ENROLLMENT_STATUSES.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={status === value}
            className={cn(
              'min-h-11 rounded-md border px-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
              status === value
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background hover:bg-muted',
            )}
            onClick={() => {
              setStatus(value);
              setPage(1);
            }}
          >
            {tabLabels[value]}
          </button>
        ))}
      </div>
      <FilterBar
        label="Busca"
        search={
          <FilterField label="Buscar por nome, CPF ou protocolo" id="enrollments-search">
            <Input
              id="enrollments-search"
              type="search"
              autoComplete="off"
              maxLength={120}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              onClear={clearSearch}
            />
          </FilterField>
        }
        activeCount={0}
        searchActive={search !== ''}
        // The search field has its own clear button, and the tabs are not filters to reset.
        hideClear
        onClear={clearSearch}
      />
      <div role="tabpanel" aria-label={tabLabels[status]} className="flex flex-col gap-4">
        {body}
      </div>
    </>
  );
}

export function EnrollmentsPage() {
  const { actor, status } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'enrollments.list');

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <PageHeader title="Inscrições" />
      {status === 'loading' ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : allowed ? (
        <>
          <CopyEnrollmentLink />
          <Queue />
        </>
      ) : (
        <p>{NO_ACCESS}</p>
      )}
    </div>
  );
}
