import { getApiGroupsOptions, type Group } from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, Users } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ListEmptyState } from '@/components/ui/empty-state';
import { FilterBar, FilterField } from '@/components/ui/filter-bar';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { useIsWide } from '@/lib/use-is-wide';
import { cn } from '@/lib/utils';
import { GroupFormDialog } from './group-form-dialog';
import { isMyGroup } from './group-ref';
import {
  athleteCount,
  GROUP_SITUATIONS,
  GROUPS_NAV_LABEL,
  NO_ACCESS,
  type GroupSituation,
} from './labels';
import { Badge, GroupSwatch, LoadingNote, RetryNote } from './ui-parts';
import { useDebounced } from './use-groups';

const DEFAULT_SITUATION: GroupSituation = 'true';

/** `Sub-14 · Iniciante · Corridas`, or null when the group has no hints. */
function hintsLine(group: Group): string | null {
  const parts = [
    group.recommendedCategory?.name,
    group.recommendedLevel?.name,
    ...group.modalities.map((modality) => modality.name),
  ].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(' · ') : null;
}

function coachNames(group: Group): string {
  const names = group.coaches.filter((coach) => coach.active).map((coach) => coach.name);
  return names.length > 0 ? names.join(', ') : 'Sem treinador(a)';
}

/** The groups the actor coaches come first; each part keeps the API's order (by name). */
function mineFirst(groups: readonly Group[], actor: Actor): Group[] {
  const mine = groups.filter((group) => isMyGroup(actor, group));
  return [...mine, ...groups.filter((group) => !isMyGroup(actor, group))];
}

function GroupName({ group, actor }: { group: Group; actor: Actor }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      <GroupSwatch color={group.color} />
      <Link
        to={`/grupos/${group.id}`}
        className="flex min-h-11 min-w-0 items-center break-words font-semibold text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {group.name}
      </Link>
      {isMyGroup(actor, group) && <Badge tone="accent">Meu grupo</Badge>}
      {!group.active && <Badge>Desativado</Badge>}
    </span>
  );
}

function GroupCard({ group, actor }: { group: Group; actor: Actor }) {
  const hints = hintsLine(group);
  return (
    <li aria-label={group.name}>
      <Card className="flex flex-col gap-1">
        <GroupName group={group} actor={actor} />
        {hints && <p className="text-sm text-muted-foreground">{hints}</p>}
        <p className="text-sm">{athleteCount(group.memberCount)}</p>
        <p className="text-sm text-muted-foreground">Treinadores: {coachNames(group)}</p>
      </Card>
    </li>
  );
}

function GroupTable({ groups, actor }: { groups: readonly Group[]; actor: Actor }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Grupos</caption>
        <thead className="bg-muted text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">
              Grupo
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Dicas
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Treinadores
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Atletas
            </th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => (
            <tr key={group.id} className="border-t border-border align-middle">
              <td className="px-3 py-1">
                <GroupName group={group} actor={actor} />
              </td>
              <td className="px-3 py-1 text-muted-foreground">{hintsLine(group) ?? '—'}</td>
              <td className="px-3 py-1">{coachNames(group)}</td>
              <td className="px-3 py-1">{group.memberCount}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GroupsList({ actor }: { actor: Actor }) {
  const navigate = useNavigate();
  const wide = useIsWide();
  const [search, setSearch] = useState('');
  const [situation, setSituation] = useState<GroupSituation>(DEFAULT_SITUATION);
  const [creating, setCreating] = useState(false);
  const term = useDebounced(search.trim(), 300);

  const list = useQuery({
    ...getApiGroupsOptions({
      query: { active: situation, ...(term !== '' && { search: term }) },
    }),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const groups = useMemo(() => (list.data ? mineFirst(list.data, actor) : []), [list.data, actor]);

  const canCreate = can(actor, 'groups.create');
  const filtering = term !== '' || situation !== DEFAULT_SITUATION;
  const newGroupButton = (
    <Button onClick={() => setCreating(true)}>
      <Plus aria-hidden="true" className="size-4" />
      Novo grupo
    </Button>
  );
  function clearFilters() {
    setSearch('');
    setSituation(DEFAULT_SITUATION);
  }

  let body: ReactNode;
  if (list.isError) {
    body = (
      <RetryNote
        message="Não foi possível carregar os grupos."
        onRetry={() => void list.refetch()}
      />
    );
  } else if (list.isPending) {
    body = <LoadingNote />;
  } else if (groups.length === 0) {
    body = (
      <ListEmptyState
        icon={Users}
        title="Nenhum grupo ainda."
        description={canCreate ? 'Crie o primeiro grupo para organizar os atletas.' : undefined}
        hasActiveFilters={filtering}
        onClearFilters={clearFilters}
        action={canCreate && newGroupButton}
      />
    );
  } else if (wide) {
    body = <GroupTable groups={groups} actor={actor} />;
  } else {
    body = (
      <ul
        aria-label="Grupos"
        className={cn('grid grid-cols-1 gap-3', list.isPlaceholderData && 'opacity-60')}
      >
        {groups.map((group) => (
          <GroupCard key={group.id} group={group} actor={actor} />
        ))}
      </ul>
    );
  }

  return (
    <>
      <PageHeader title={GROUPS_NAV_LABEL} actions={canCreate && newGroupButton} />
      <FilterBar
        search={
          <FilterField label="Buscar por nome" id="groups-search">
            <Input
              id="groups-search"
              type="search"
              autoComplete="off"
              maxLength={120}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onClear={() => setSearch('')}
            />
          </FilterField>
        }
        activeCount={situation !== DEFAULT_SITUATION ? 1 : 0}
        searchActive={search !== ''}
        hideClear={filtering && list.data !== undefined && groups.length === 0}
        onClear={clearFilters}
      >
        <FilterField label="Situação" id="groups-situation">
          <Select
            id="groups-situation"
            value={situation}
            onChange={(event) => setSituation(event.target.value as GroupSituation)}
          >
            {GROUP_SITUATIONS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </FilterField>
      </FilterBar>
      {body}
      {creating && (
        <GroupFormDialog
          onClose={() => setCreating(false)}
          onSaved={(saved) => void navigate(`/grupos/${saved.id}`)}
        />
      )}
    </>
  );
}

export function GroupsPage() {
  const { actor, status } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'groups.list');

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      {status === 'loading' ? (
        <>
          <PageHeader title={GROUPS_NAV_LABEL} />
          <LoadingNote />
        </>
      ) : allowed ? (
        <GroupsList actor={actor} />
      ) : (
        <>
          <PageHeader title={GROUPS_NAV_LABEL} />
          <p>{NO_ACCESS}</p>
        </>
      )}
    </div>
  );
}
