import { getApiGroupsOptions, type Group } from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, Users } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { DataList, RowLink, type DataColumn } from '@/components/ui/data-list';
import { ListEmptyState } from '@/components/ui/empty-state';
import { FilterBar, FilterField } from '@/components/ui/filter-bar';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { useCurrentActor } from '@/features/auth/use-current-actor';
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
      <RowLink to={`/grupos/${group.id}`} className="min-w-0 break-words font-semibold underline">
        {group.name}
      </RowLink>
      {isMyGroup(actor, group) && <Badge tone="accent">Meu grupo</Badge>}
      {!group.active && <Badge>Desativado</Badge>}
    </span>
  );
}

function groupColumns(actor: Actor): DataColumn<Group>[] {
  return [
    {
      key: 'name',
      label: 'Grupo',
      width: '1.4fr',
      render: (group) => <GroupName group={group} actor={actor} />,
    },
    {
      key: 'hints',
      label: 'Dicas',
      width: '1.4fr',
      slot: 'subtitle',
      render: (group) => hintsLine(group) ?? '—',
    },
    {
      key: 'coaches',
      label: 'Treinadores',
      width: '1.2fr',
      labelOnCard: true,
      render: coachNames,
    },
    {
      key: 'athletes',
      label: 'Atletas',
      width: '6.5rem',
      render: (group) => athleteCount(group.memberCount),
    },
  ];
}

function GroupsList({ actor }: { actor: Actor }) {
  const navigate = useNavigate();
  const columns = useMemo(() => groupColumns(actor), [actor]);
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
  } else {
    body = (
      <DataList
        label="Grupos"
        columns={columns}
        items={groups}
        getKey={(group) => group.id}
        getLabel={(group) => group.name}
        stale={list.isPlaceholderData}
      />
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
