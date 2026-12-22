import type { UserSummary } from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { Mail, Pencil, UserCheck, UserCog, UserX } from 'lucide-react';
import { DataList, RowAction, type DataColumn } from '@/components/ui/data-list';
import type { ReactNode } from 'react';
import { StatusBadge } from '@/components/ui/status-badge';
import { roleLabels, statusLabels } from './labels';

export type UserAction = 'edit' | 'roles' | 'deactivate' | 'reactivate' | 'resend';

const columns: DataColumn<UserSummary>[] = [
  { key: 'name', label: 'Nome', render: (user) => user.fullName, width: '1.3fr' },
  { key: 'email', label: 'E-mail', render: (user) => user.email, slot: 'subtitle', width: '1.6fr' },
  {
    key: 'roles',
    label: 'Papéis',
    render: (user) => (
      <span className="flex flex-wrap gap-1">
        {user.roles.map((role) => (
          <span key={role} className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium">
            {roleLabels[role]}
          </span>
        ))}
      </span>
    ),
    width: '1.1fr',
  },
  {
    key: 'status',
    label: 'Situação',
    render: (user) => <StatusBadge status={user.status}>{statusLabels[user.status]}</StatusBadge>,
    slot: 'badge',
    width: '6rem',
  },
];

/**
 * The users as a `DataList`: name, e-mail, role chips, status badge and the actions the actor may
 * take (the same permission checks as before; nothing new, nothing hidden).
 */
export function UserList({
  users,
  actor,
  onAction,
  resending,
  stale,
}: {
  users: UserSummary[];
  actor: Actor;
  onAction: (action: UserAction, user: UserSummary) => void;
  resending: boolean;
  stale: boolean;
}) {
  function actions(user: UserSummary): ReactNode {
    const name = user.fullName;
    return (
      <>
        {can(actor, 'users.update') && (
          <RowAction
            label="Editar dados"
            ariaLabel={`Editar dados de ${name}`}
            icon={Pencil}
            onClick={() => onAction('edit', user)}
          />
        )}
        {can(actor, 'users.setRoles') && (
          <RowAction
            label="Papéis"
            ariaLabel={`Editar papéis de ${name}`}
            icon={UserCog}
            onClick={() => onAction('roles', user)}
          />
        )}
        {user.status === 'invited' && can(actor, 'users.invite') && (
          <RowAction
            label="Reenviar convite"
            ariaLabel={`Reenviar convite para ${name}`}
            icon={Mail}
            disabled={resending}
            onClick={() => onAction('resend', user)}
          />
        )}
        {user.status !== 'inactive' &&
          user.id !== actor.userId &&
          can(actor, 'users.deactivate') && (
            <RowAction
              label="Desativar"
              ariaLabel={`Desativar ${name}`}
              icon={UserX}
              onClick={() => onAction('deactivate', user)}
            />
          )}
        {user.status === 'inactive' && can(actor, 'users.reactivate') && (
          <RowAction
            label="Reativar"
            ariaLabel={`Reativar ${name}`}
            icon={UserCheck}
            onClick={() => onAction('reactivate', user)}
          />
        )}
      </>
    );
  }

  return (
    <DataList
      label="Usuários"
      columns={columns}
      items={users}
      getKey={(user) => user.id}
      getLabel={(user) => user.fullName}
      actions={actions}
      stale={stale}
    />
  );
}

/** Skeleton rows with the same columns while the first page loads. */
export function UserListSkeleton() {
  return (
    <DataList
      label="Usuários"
      columns={columns}
      getKey={(user) => user.id}
      getLabel={(user) => user.fullName}
      actions={() => null}
      loading
    />
  );
}
