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
import { Link } from 'react-router';
import { Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ListEmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { useIsWide } from '@/lib/use-is-wide';
import { cn } from '@/lib/utils';
import { canListAthletes } from './access';
import { CoachAthleteCards, CoachAthleteTable } from './coach-athlete-list';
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
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{allLabel}</option>
        {children}
      </Select>
    </div>
  );
}

function AthleteCard({ athlete }: { athlete: AthleteSummary }) {
  return (
    <li aria-label={athlete.fullName}>
      <Card className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <Link
            to={`/atletas/${athlete.id}`}
            className="flex min-h-11 min-w-0 items-center break-words font-semibold text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {athlete.fullName}
          </Link>
          <StatusBadge status={athlete.status} />
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">
            {formatRegistration(athlete.registrationNumber)}
          </span>
          <span>{athlete.category?.name ?? 'Sem categoria'}</span>
          <span>{athlete.technicalLevel?.name ?? 'Sem nível'}</span>
        </div>
      </Card>
    </li>
  );
}

function AthleteTable({ athletes }: { athletes: AthleteSummary[] }) {
  return (
    <div className="overflow-x-auto">
      <table aria-label="Atletas" className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-border">
            {['Matrícula', 'Nome', 'Categoria', 'Nível', 'Situação'].map((name) => (
              <th key={name} scope="col" className="px-3 py-2 font-semibold">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {athletes.map((athlete) => (
            <tr key={athlete.id} className="border-b border-border">
              <td className="px-3 py-1">{formatRegistration(athlete.registrationNumber)}</td>
              <td className="px-3 py-1">
                <Link
                  to={`/atletas/${athlete.id}`}
                  className="flex min-h-11 items-center font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {athlete.fullName}
                </Link>
              </td>
              <td className="px-3 py-1">{athlete.category?.name ?? 'Sem categoria'}</td>
              <td className="px-3 py-1">{athlete.technicalLevel?.name ?? 'Sem nível'}</td>
              <td className="px-3 py-1">
                <StatusBadge status={athlete.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AthleteCards({ athletes }: { athletes: AthleteSummary[] }) {
  return (
    <ul aria-label="Atletas" className="grid grid-cols-1 gap-3">
      {athletes.map((athlete) => (
        <AthleteCard key={athlete.id} athlete={athlete} />
      ))}
    </ul>
  );
}

/** The two lists `GET /athletes` answers, told apart by `view`: full, or a coach's (M5-D1). */
function Results({ data }: { data: AthleteListResponse }) {
  const wide = useIsWide();
  if (data.view === 'coach') {
    const Rows = wide ? CoachAthleteTable : CoachAthleteCards;
    return <Rows athletes={data.athletes} />;
  }
  const Rows = wide ? AthleteTable : AthleteCards;
  return <Rows athletes={data.athletes} />;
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

function List() {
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
        <div className={cn(list.isPlaceholderData && 'opacity-60')}>
          <Results data={list.data} />
        </div>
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
      <form
        aria-label="Busca e filtros"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(event) => event.preventDefault()}
      >
        <div className="flex min-w-0 flex-col gap-1 sm:col-span-2 lg:col-span-4">
          <Label htmlFor="athletes-search">
            {/* A coach's list is searched by name only (M5-D1). */}
            {list.data?.view === 'coach' ? 'Buscar por nome' : 'Buscar por nome, CPF ou matrícula'}
          </Label>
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
        </div>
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
          {ATHLETE_STATUSES.map((status) => (
            <option key={status} value={status}>
              {athleteStatusLabels[status]}
            </option>
          ))}
        </FilterSelect>
        {/* The empty state offers its own "Limpar filtros" when nothing matches. */}
        {filtering && list.data?.athletes.length !== 0 && (
          <div className="sm:col-span-2 lg:col-span-4">
            <Button type="button" variant="secondary" onClick={clearFilters}>
              Limpar filtros
            </Button>
          </div>
        )}
      </form>
      <div className="flex flex-col gap-4">{body}</div>
    </>
  );
}

export function AthletesPage() {
  const { actor, status } = useCurrentActor();
  const allowed = canListAthletes(actor);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Atletas</h1>
      {status === 'loading' ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : allowed ? (
        <List />
      ) : (
        <p>{NO_ACCESS}</p>
      )}
    </div>
  );
}
