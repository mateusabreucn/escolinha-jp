import { getApiTrainingsOptions, type TrainingSummary } from '@escolinha/api-client';
import { can, trainingModeLabels } from '@escolinha/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Dumbbell } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ListEmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { useIsWide } from '@/lib/use-is-wide';
import { cn } from '@/lib/utils';
import { LIBRARY_ERROR, NO_ACCESS } from './labels';
import { useDebounced } from './use-debounced';

type Scope = 'mine' | 'all';

const linkClass =
  'flex min-h-11 min-w-0 items-center break-words font-semibold text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-medium">
      {children}
    </span>
  );
}

function TrainingCard({ training }: { training: TrainingSummary }) {
  return (
    <li aria-label={training.title}>
      <Card className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <Link to={`/treinos/${training.id}`} className={linkClass}>
            {training.title}
          </Link>
          {training.inUse && <Badge>Em uso</Badge>}
        </div>
        {training.goal && (
          <p className="line-clamp-2 text-sm text-muted-foreground">{training.goal}</p>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{training.owner.name}</span>
          <span>{trainingModeLabels[training.mode]}</span>
        </div>
      </Card>
    </li>
  );
}

function TrainingTable({ trainings }: { trainings: TrainingSummary[] }) {
  return (
    <div className="overflow-x-auto">
      <table aria-label="Treinos" className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-border">
            {['Título', 'Treinador(a)', 'Tipo', 'Situação'].map((name) => (
              <th key={name} scope="col" className="px-3 py-2 font-semibold">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {trainings.map((training) => (
            <tr key={training.id} className="border-b border-border">
              <td className="px-3 py-1">
                <Link to={`/treinos/${training.id}`} className={cn(linkClass, 'font-medium')}>
                  {training.title}
                </Link>
              </td>
              <td className="px-3 py-1">{training.owner.name}</td>
              <td className="px-3 py-1">{trainingModeLabels[training.mode]}</td>
              <td className="px-3 py-1">{training.inUse ? 'Em uso' : 'Sem uso'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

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
  const wide = useIsWide();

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
                <Link to="/treinos/novo">Novo treino</Link>
              </Button>
            )
          )
        }
      />
    );
  } else {
    body = (
      <div className={cn(list.isPlaceholderData && 'opacity-60')}>
        {wide ? (
          <TrainingTable trainings={list.data} />
        ) : (
          <ul aria-label="Treinos" className="grid grid-cols-1 gap-3">
            {list.data.map((training) => (
              <TrainingCard key={training.id} training={training} />
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <>
      <ScopeSwitch scope={scope} onChange={setScope} />
      <form aria-label="Busca" onSubmit={(event) => event.preventDefault()}>
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="trainings-search">Buscar pelo título</Label>
          <Input
            id="trainings-search"
            type="search"
            autoComplete="off"
            maxLength={120}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onClear={() => setSearch('')}
          />
        </div>
      </form>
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Treinos</h1>
        {canCreate && (
          <Button asChild>
            <Link to="/treinos/novo">Novo treino</Link>
          </Button>
        )}
      </div>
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
