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
import { Button } from '@/components/ui/button';
import { DataList, type DataColumn } from '@/components/ui/data-list';
import { ListEmptyState } from '@/components/ui/empty-state';
import { FilterBar, FilterField } from '@/components/ui/filter-bar';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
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

function List({ asCoach }: { asCoach: boolean }) {
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  const term = useDebounced(search.trim(), 300);
  const catalogs = useAthleteCatalogs();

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

  function setFilter<K extends keyof Filters>(key: K, value: Filters[K]) {
    setFilters({ ...filters, [key]: value });
    setPage(1);
  }

  function clearFilters() {
    setSearch('');
    setFilters(NO_FILTERS);
    setPage(1);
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
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              onClear={() => {
                setSearch('');
                setPage(1);
              }}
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
          {/* A coach never gets an inactive athlete (M5-D1): the filter would find no one. */}
          {ATHLETE_STATUSES.filter((status) => !asCoach || status !== 'inactive').map((status) => (
            <option key={status} value={status}>
              {athleteStatusLabels[status]}
            </option>
          ))}
        </FilterSelect>
      </FilterBar>
      <div className="flex flex-col gap-4">{body}</div>
    </>
  );
}

export function AthletesPage() {
  const { actor, status } = useCurrentActor();
  const allowed = canListAthletes(actor);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <PageHeader title="Atletas" />
      {status === 'loading' ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : allowed ? (
        <List asCoach={listsAsCoach(actor)} />
      ) : (
        <p>{NO_ACCESS}</p>
      )}
    </div>
  );
}
