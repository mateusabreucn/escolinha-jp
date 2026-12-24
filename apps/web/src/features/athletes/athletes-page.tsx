import {
  getApiAthletesOptions,
  type AthleteListResponse,
  type AthleteSummary,
} from '@escolinha/api-client';
import {
  ATHLETE_STATUSES,
  athleteStatusLabels,
  formatRegistration,
  type AthleteStatus,
} from '@escolinha/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { Users } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { DataList, type DataColumn } from '@/components/ui/data-list';
import { ListEmptyState } from '@/components/ui/empty-state';
import { FilterBar, FilterField } from '@/components/ui/filter-bar';
import { Input } from '@/components/ui/input';
import { Page } from '@/components/ui/page';
import { Select } from '@/components/ui/select';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { parsePage, useKeptSearch } from '@/lib/list-view';
import { canListAthletes, listsAsCoach } from './access';
import { CoachAthleteList } from './coach-athlete-list';
import { modalityOptionLabels, useAthleteCatalogs } from './hooks';
import { NO_ACCESS } from './labels';
import { StatusBadge } from './status-badge';

const PAGE_SIZE = 25;

interface Filters {
  modalityId: string;
  technicalLevelId: string;
  categoryId: string;
  status: '' | AthleteStatus;
}

const NO_FILTERS: Filters = { modalityId: '', technicalLevelId: '', categoryId: '', status: '' };

/** What the API takes as an id: it answers anything else with an error. */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** The name of each filter in the address. */
const PARAMS = {
  modalityId: 'modalidade',
  technicalLevelId: 'nivel',
  categoryId: 'categoria',
  status: 'situacao',
} as const satisfies Record<keyof Filters, string>;

/**
 * An id filter read from the address: empty unless it is an id and, once the catalog is loaded,
 * one that the catalog offers.
 */
function knownId(value: string | null, catalog: readonly { id: string }[] | undefined): string {
  if (value === null || !ID.test(value)) return '';
  return catalog === undefined || catalog.some((row) => row.id === value) ? value : '';
}

function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

function FilterSelect({
  id,
  label,
  value,
  onChange,
  allLabel,
  children,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  allLabel: string;
  children: ReactNode;
}) {
  return (
    <FilterField label={label} id={id}>
      <Select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{allLabel}</option>
        {children}
      </Select>
    </FilterField>
  );
}

const athleteColumns: DataColumn<AthleteSummary>[] = [
  { key: 'name', label: 'Nome', width: '1.8fr', render: (athlete) => athlete.fullName },
  {
    key: 'registration',
    label: 'Matrícula',
    width: '6rem',
    slot: 'subtitle',
    render: (athlete) => formatRegistration(athlete.registrationNumber),
  },
  {
    key: 'category',
    label: 'Categoria',
    width: '1fr',
    render: (athlete) => athlete.category?.name ?? 'Sem categoria',
  },
  {
    key: 'level',
    label: 'Nível',
    width: '1fr',
    render: (athlete) => athlete.technicalLevel?.name ?? 'Sem nível',
  },
  {
    key: 'status',
    label: 'Situação',
    width: '6rem',
    slot: 'badge',
    render: (athlete) => <StatusBadge status={athlete.status} />,
  },
];

/** The two lists `GET /athletes` answers, told apart by `view`: full, or a coach's (M5-D1). */
function Results({ data, stale }: { data: AthleteListResponse; stale: boolean }) {
  if (data.view === 'coach') return <CoachAthleteList athletes={data.athletes} stale={stale} />;
  return (
    <DataList
      label="Atletas"
      columns={athleteColumns}
      items={data.athletes}
      getKey={(athlete) => athlete.id}
      getLabel={(athlete) => athlete.fullName}
      rowHref={(athlete) => `/atletas/${athlete.id}`}
      stale={stale}
    />
  );
}

function Empty({
  view,
  filtering,
  onClearFilters,
}: {
  view: AthleteListResponse['view'];
  filtering: boolean;
  onClearFilters: () => void;
}) {
  if (view === 'coach') {
    return (
      <ListEmptyState
        icon={Users}
        title="Você ainda não tem atletas."
        description="Aqui aparecem os atletas dos seus grupos e os que têm um treino individual seu marcado de hoje em diante."
        hasActiveFilters={filtering}
        onClearFilters={onClearFilters}
      />
    );
  }
  return (
    <ListEmptyState
      icon={Users}
      title="Nenhum atleta cadastrado."
      description="Os atletas entram aqui quando uma inscrição é aprovada."
      hasActiveFilters={filtering}
      onClearFilters={onClearFilters}
    />
  );
}

function List({ asCoach, userId }: { asCoach: boolean; userId: string | null }) {
  const [search, setSearch] = useKeptSearch('athletes', userId);
  const term = useDebounced(search.trim(), 300);
  const catalogs = useAthleteCatalogs();
  // A coach never gets an inactive athlete (M5-D1): the filter would find no one.
  const statuses = ATHLETE_STATUSES.filter((status) => !asCoach || status !== 'inactive');
  // The filters and the page live in the address, so that going back shows the same view.
  const [params, setParams] = useSearchParams();
  const page = parsePage(params.get('pagina'));
  const filters: Filters = {
    modalityId: knownId(params.get(PARAMS.modalityId), catalogs.modalities.data),
    technicalLevelId: knownId(params.get(PARAMS.technicalLevelId), catalogs.levels.data),
    categoryId: knownId(params.get(PARAMS.categoryId), catalogs.categories.data),
    status: statuses.find((status) => status === params.get(PARAMS.status)) ?? '',
  };

  const list = useQuery({
    ...getApiAthletesOptions({
      query: {
        page,
        pageSize: PAGE_SIZE,
        ...(term !== '' && { search: term }),
        ...(filters.modalityId !== '' && { modalityId: filters.modalityId }),
        ...(filters.technicalLevelId !== '' && { technicalLevelId: filters.technicalLevelId }),
        ...(filters.categoryId !== '' && { categoryId: filters.categoryId }),
        ...(filters.status !== '' && { status: filters.status }),
      },
    }),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const filtering = term !== '' || Object.values(filters).some((value) => value !== '');
  const noResults = filtering && list.data?.athletes.length === 0;
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE_SIZE));

  const pastTheEnd = list.data !== undefined && !list.isPlaceholderData && page > pages;

  function show(nextFilters: Filters, nextPage = 1) {
    const next = new URLSearchParams();
    for (const [key, name] of Object.entries(PARAMS)) {
      const value = nextFilters[key as keyof Filters];
      if (value !== '') next.set(name, value);
    }
    if (nextPage > 1) next.set('pagina', String(nextPage));
    if (next.toString() === params.toString()) return;
    // Replaced, so that "back" leaves the list instead of walking through its filters.
    setParams(next, { replace: true });
  }

  useEffect(() => {
    if (pastTheEnd) show(filters);
  });

  function setFilter<K extends keyof Filters>(key: K, value: Filters[K]) {
    show({ ...filters, [key]: value });
  }

  function changeSearch(value: string) {
    setSearch(value);
    show(filters);
  }

  function clearFilters() {
    setSearch('');
    show(NO_FILTERS);
  }

  let body: ReactNode;
  if (list.isError) {
    const apiError = readApiError(list.error);
    body =
      apiError?.code === 'forbidden' ? (
        <p>{NO_ACCESS}</p>
      ) : (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p>Não foi possível carregar os atletas.</p>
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
  } else if (list.data.athletes.length === 0) {
    body = <Empty view={list.data.view} filtering={filtering} onClearFilters={clearFilters} />;
  } else {
    body = (
      <>
        <Results data={list.data} stale={list.isPlaceholderData} />
        {pages > 1 && (
          <nav
            aria-label="Páginas"
            className="flex items-center justify-between gap-3 md:justify-end"
          >
            <Button
              type="button"
              variant="secondary"
              disabled={page <= 1}
              onClick={() => show(filters, page - 1)}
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
              onClick={() => show(filters, page + 1)}
            >
              Próxima
            </Button>
          </nav>
        )}
      </>
    );
  }

  return (
    <Page
      title="Atletas"
      toolbar={
        <FilterBar
          label="Busca e filtros"
          search={
            <FilterField
              // A coach's list is searched by name only (M5-D1).
              label={asCoach ? 'Buscar por nome' : 'Buscar por nome, CPF ou matrícula'}
              id="athletes-search"
            >
              <Input
                id="athletes-search"
                type="search"
                autoComplete="off"
                maxLength={120}
                value={search}
                onChange={(event) => changeSearch(event.target.value)}
                onClear={() => changeSearch('')}
              />
            </FilterField>
          }
          activeCount={Object.values(filters).filter((value) => value !== '').length}
          searchActive={term !== ''}
          hideClear={noResults}
          onClear={clearFilters}
        >
          <FilterSelect
            id="athletes-modality"
            label="Modalidade"
            allLabel="Todas"
            value={filters.modalityId}
            onChange={(value) => setFilter('modalityId', value)}
          >
            {modalityOptionLabels(catalogs.modalities.data ?? []).map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect
            id="athletes-level"
            label="Nível"
            allLabel="Todos"
            value={filters.technicalLevelId}
            onChange={(value) => setFilter('technicalLevelId', value)}
          >
            {(catalogs.levels.data ?? []).map((level) => (
              <option key={level.id} value={level.id}>
                {level.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect
            id="athletes-category"
            label="Categoria"
            allLabel="Todas"
            value={filters.categoryId}
            onChange={(value) => setFilter('categoryId', value)}
          >
            {(catalogs.categories.data ?? []).map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect
            id="athletes-status"
            label="Situação"
            allLabel="Todas"
            value={filters.status}
            onChange={(value) => setFilter('status', value as Filters['status'])}
          >
            {statuses.map((status) => (
              <option key={status} value={status}>
                {athleteStatusLabels[status]}
              </option>
            ))}
          </FilterSelect>
        </FilterBar>
      }
    >
      {body}
    </Page>
  );
}

export function AthletesPage() {
  const { actor, status, user } = useCurrentActor();
  const allowed = canListAthletes(actor);

  if (status === 'loading') {
    return (
      <Page title="Atletas">
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      </Page>
    );
  }
  return allowed ? (
    <List asCoach={listsAsCoach(actor)} userId={user?.id ?? null} />
  ) : (
    <Page title="Atletas">
      <p>{NO_ACCESS}</p>
    </Page>
  );
}
