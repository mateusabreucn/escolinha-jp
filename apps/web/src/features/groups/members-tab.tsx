import {
  getApiGroupsByIdMembersOptions,
  type Group,
  type GroupMember,
} from '@escolinha/api-client';
import { athleteStatusLabels } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatDay } from '@/lib/format-day';
import { cn } from '@/lib/utils';
import { AddMembersDialog } from './add-members-dialog';
import { LeaveDialog } from './leave-dialog';
import { Badge, LoadingNote, RetryNote } from './ui-parts';

function stayText(member: GroupMember): string {
  return member.leftAt === null
    ? `Desde ${formatDay(member.joinedAt)}`
    : `${formatDay(member.joinedAt)} a ${formatDay(member.leftAt)}`;
}

function MemberCard({
  member,
  onLeave,
}: {
  member: GroupMember;
  /** Only open stays of a group the actor manages can be ended. */
  onLeave: ((member: GroupMember) => void) | null;
}) {
  const meta = [member.category?.name, member.technicalLevel?.name].filter(Boolean).join(' · ');
  return (
    <li aria-label={member.fullName}>
      <Card className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            <span className="min-w-0 break-words">{member.fullName}</span>
            {member.status !== 'active' && <Badge>{athleteStatusLabels[member.status]}</Badge>}
          </p>
          {meta !== '' && <p className="text-sm text-muted-foreground">{meta}</p>}
          <p className="text-sm text-muted-foreground">{stayText(member)}</p>
        </div>
        {onLeave && member.leftAt === null && (
          <Button
            variant="secondary"
            className="shrink-0"
            aria-label={`Remover ${member.fullName}`}
            onClick={() => onLeave(member)}
          >
            Remover
          </Button>
        )}
      </Card>
    </li>
  );
}

/** The roster: who is in today, or every stay with "Ver histórico"; add and leave when allowed. */
export function MembersTab({ group, canManage }: { group: Group; canManage: boolean }) {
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
      <p className="text-muted-foreground">
        {history ? 'Nenhum atleta passou pelo grupo ainda.' : 'Nenhum atleta no grupo hoje.'}
      </p>
    );
  } else {
    body = (
      <ul
        aria-label="Atletas do grupo"
        className={cn('grid grid-cols-1 gap-3 sm:grid-cols-2', query.isFetching && 'opacity-60')}
      >
        {query.data.members.map((member) => (
          <MemberCard
            key={`${member.athleteId}-${member.joinedAt}`}
            member={member}
            onLeave={canManage ? setLeaving : null}
          />
        ))}
      </ul>
    );
  }

  return (
    <div className="flex flex-col gap-3 pt-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        {canManage && (
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" className="size-4" />
            Adicionar atletas
          </Button>
        )}
        <Button
          variant="secondary"
          aria-pressed={history}
          onClick={() => setHistory((current) => !current)}
        >
          Ver histórico
        </Button>
      </div>
      {body}
      {adding && <AddMembersDialog group={group} onClose={() => setAdding(false)} />}
      {leaving && <LeaveDialog group={group} member={leaving} onClose={() => setLeaving(null)} />}
    </div>
  );
}
