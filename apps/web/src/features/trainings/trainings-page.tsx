import { getApiTrainingsOptions, type TrainingSummary } from '@escolinha/api-client';
import { can, trainingModeLabels } from '@escolinha/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Dumbbell, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { DataList, type DataColumn } from '@/components/ui/data-list';
import { ListEmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { FilterBar, FilterField } from '@/components/ui/filter-bar';
import { PageHeader } from '@/components/ui/page-header';
import { StatusBadge } from '@/components/ui/status-badge';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LIBRARY_ERROR, NO_ACCESS } from './labels';
import { useDebounced } from './use-debounced';

type Scope = 'mine' | 'all';

const columns: DataColumn<TrainingSummary>[] = [
  { key: 'title', label: 'Título', width: '1.6fr', render: (training) => training.title },
  {
    key: 'goal',
    label: 'Objetivo',
    width: '1.6fr',
    slot: 'subtitle',
    title: (training) => training.goal ?? undefined,
    render: (training) => training.goal ?? '—',
  },
  {
    key: 'owner',
    label: 'Treinador(a)',
    width: '1.1fr',
    render: (training) => training.owner.name,
  },
  {
    key: 'mode',
    label: 'Tipo',
    width: '9rem',
    render: (training) => trainingModeLabels[training.mode],
  },
  {
    key: 'inUse',
    label: 'Situação',
    width: '6rem',
    slot: 'badge',
    render: (training) =>
      training.inUse ? <StatusBadge status="info">Em uso</StatusBadge> : 'Sem uso',
  },
];

function ScopeSwitch({ scope, onChange }: { scope: Scope; onChange: (scope: Scope) => void }) {
  return (
    <div role="group" aria-label="Quais treinos mostrar" className="flex gap-2">
      {(
        [
          ['mine', 'Meus'],
          ['all', 'Todos'],
        ] as const
      ).map(([value, label]) => (
        <Button
          key={value}
          type="button"
          variant={scope === value ? 'primary' : 'secondary'}
          aria-pressed={scope === value}
          className="flex-1 sm:flex-none"
          onClick={() => onChange(value)}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}

function Library({ canCreate }: { canCreate: boolean }) {
  // A coach opens on their own trainings; management without the role owns none.
  const [scope, setScope] = useState<Scope>(canCreate ? 'mine' : 'all');
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim(), 300);

  const list = useQuery({
    ...getApiTrainingsOptions({
      query: {
        ...(scope === 'mine' && { mine: 'true' as const }),
        ...(term !== '' && { search: term }),
      },
    }),
    placeholderData: keepPreviousData,
    retry: false,
  });

  let body: ReactNode;
  if (list.isError) {
    body =
      readApiError(list.error)?.code === 'forbidden' ? (
        <p>{NO_ACCESS}</p>
      ) : (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p>{LIBRARY_ERROR}</p>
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
  } else if (list.data.length === 0) {
    body = (
      <ListEmptyState
        icon={Dumbbell}
        title={scope === 'mine' ? 'Você ainda não tem treinos.' : 'Nenhum treino cadastrado.'}
        description="Os treinos da biblioteca podem ser agendados para grupos e atletas."
        hasActiveFilters={term !== ''}
        onClearFilters={() => setSearch('')}
        action={
          scope === 'mine' ? (
            <Button type="button" variant="secondary" onClick={() => setScope('all')}>
              Ver todos os treinos
            </Button>
          ) : (
            canCreate && (
              <Button asChild>
                <Link to="/treinos/novo">
                  <Plus aria-hidden="true" className="size-4" />
                  Novo treino
                </Link>
              </Button>
            )
          )
        }
      />
    );
  } else {
    body = (
      <DataList
        label="Treinos"
        columns={columns}
        items={list.data}
        getKey={(training) => training.id}
        getLabel={(training) => training.title}
        rowHref={(training) => `/treinos/${training.id}`}
        stale={list.isPlaceholderData}
      />
    );
  }

  return (
    <>
      <ScopeSwitch scope={scope} onChange={setScope} />
      <FilterBar
        label="Busca"
        search={
          <FilterField label="Buscar pelo título" id="trainings-search">
            <Input
              id="trainings-search"
              type="search"
              autoComplete="off"
              maxLength={120}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onClear={() => setSearch('')}
            />
          </FilterField>
        }
        activeCount={0}
        searchActive={search !== ''}
        hideClear={term !== '' && list.data?.length === 0}
        onClear={() => setSearch('')}
      />
      <div className="flex flex-col gap-4">{body}</div>
    </>
  );
}

export function TrainingsPage() {
  const { actor, status } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'trainings.list');
  const canCreate = actor !== null && can(actor, 'trainings.create');

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <PageHeader
        title="Treinos"
        actions={
          canCreate && (
            <Button asChild>
              <Link to="/treinos/novo">
                <Plus aria-hidden="true" className="size-4" />
                Novo treino
              </Link>
            </Button>
          )
        }
      />
      {status === 'loading' ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : allowed ? (
        <Library canCreate={canCreate} />
      ) : (
        <p>{NO_ACCESS}</p>
      )}
    </div>
  );
}
