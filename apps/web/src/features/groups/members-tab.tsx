import {
  getApiGroupsByIdMembersOptions,
  type Group,
  type GroupMember,
} from '@escolinha/api-client';
import { athleteStatusLabels, can, type Actor } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { Plus, UserMinus, Users } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { DataList, RowAction, RowLink, type DataColumn } from '@/components/ui/data-list';
import { EmptyState } from '@/components/ui/empty-state';
import { PageActions, PageToolbar } from '@/components/ui/page';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { formatDay } from '@/lib/format-day';
import { AddMembersDialog } from './add-members-dialog';
import { isMyGroup } from './group-ref';
import { LeaveDialog } from './leave-dialog';
import { Badge, LoadingNote, RetryNote } from './ui-parts';

function stayText(member: GroupMember): string {
  return member.leftAt === null
    ? `Desde ${formatDay(member.joinedAt)}`
    : `${formatDay(member.joinedAt)} a ${formatDay(member.leftAt)}`;
}

const columns = (opens: (member: GroupMember) => boolean): DataColumn<GroupMember>[] => [
  {
    key: 'name',
    label: 'Atleta',
    width: '1.6fr',
    title: (member) => member.fullName,
    render: (member) => (
      <span className="flex min-w-0 flex-wrap items-center gap-2">
        {opens(member) ? (
          <RowLink
            to={`/atletas/${member.athleteId}`}
            className="min-w-0 break-words font-medium underline cut-cells:truncate"
          >
            {member.fullName}
          </RowLink>
        ) : (
          <span className="min-w-0 break-words cut-cells:truncate">{member.fullName}</span>
        )}
        {member.status !== 'active' && <Badge>{athleteStatusLabels[member.status]}</Badge>}
      </span>
    ),
  },
  {
    key: 'meta',
    label: 'Categoria e nível',
    width: '1.2fr',
    slot: 'subtitle',
    render: (member) =>
      [member.category?.name, member.technicalLevel?.name].filter(Boolean).join(' · ') || '—',
  },
  { key: 'stay', label: 'No grupo', width: '1.4fr', render: stayText },
];

/**
 * Whether the name opens the profile. The panel is not told whom a coach coaches (M5 spec §5), so a
 * coach gets a link only where it is certain (M5-D1): a current member, not inactive, of an active
 * group of theirs.
 */
function opensProfile(actor: Actor | null, group: Group, member: GroupMember): boolean {
  if (can(actor, 'athletes.read', { athleteId: member.athleteId })) return true;
  return (
    group.active &&
    isMyGroup(actor, group) &&
    member.leftAt === null &&
    member.status !== 'inactive'
  );
}

/** The roster: who is in today, or every stay with "Ver histórico"; add and leave when allowed. */
export function MembersTab({ group, canManage }: { group: Group; canManage: boolean }) {
  const { actor } = useCurrentActor();
  const [history, setHistory] = useState(false);
  const [adding, setAdding] = useState(false);
  const [leaving, setLeaving] = useState<GroupMember | null>(null);

  const query = useQuery({
    ...getApiGroupsByIdMembersOptions({
      path: { id: group.id },
      ...(history && { query: { history: 'true' as const } }),
    }),
    retry: false,
  });

  let body: ReactNode;
  if (query.isError) {
    body = (
      <RetryNote
        message="Não foi possível carregar os atletas do grupo."
        onRetry={() => void query.refetch()}
      />
    );
  } else if (query.isPending) {
    body = <LoadingNote />;
  } else if (query.data.members.length === 0) {
    body = (
      <EmptyState
        icon={Users}
        title={history ? 'Nenhum atleta passou pelo grupo ainda.' : 'Nenhum atleta no grupo hoje.'}
        description={
          canManage && !history
            ? 'Use “Adicionar atletas” para incluir quem treina neste grupo.'
            : undefined
        }
      />
    );
  } else {
    body = (
      <DataList
        label="Atletas do grupo"
        columns={columns((member) => opensProfile(actor, group, member))}
        items={query.data.members}
        getKey={(member) => `${member.athleteId}-${member.joinedAt}`}
        getLabel={(member) => member.fullName}
        // Only open stays of a group the actor manages can be ended.
        actions={
          canManage
            ? (member) =>
                member.leftAt === null && (
                  <RowAction
                    label="Remover"
                    ariaLabel={`Remover ${member.fullName}`}
                    icon={UserMinus}
                    onClick={() => setLeaving(member)}
                  />
                )
            : undefined
        }
        actionsWidth="5rem"
        stale={query.isFetching}
      />
    );
  }

  return (
    <>
      {canManage && (
        <PageActions>
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" className="size-4" />
            Adicionar atletas
          </Button>
        </PageActions>
      )}
      <PageToolbar>
        <Button
          variant="secondary"
          aria-pressed={history}
          onClick={() => setHistory((current) => !current)}
        >
          Ver histórico
        </Button>
      </PageToolbar>
      {body}
      {adding && <AddMembersDialog group={group} onClose={() => setAdding(false)} />}
      {leaving && <LeaveDialog group={group} member={leaving} onClose={() => setLeaving(null)} />}
    </>
  );
}
