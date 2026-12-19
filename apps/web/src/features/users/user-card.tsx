import type { UserSummary } from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { roleLabels, statusLabels, type UserStatus } from './labels';

const badgeClass: Record<UserStatus, string> = {
  invited: 'border-accent bg-accent text-accent-foreground',
  active: 'border-success text-success',
  inactive: 'border-border bg-muted text-muted-foreground',
};

export type UserAction = 'edit' | 'roles' | 'deactivate' | 'reactivate' | 'resend';

/** One user as a card: name, status badge, email, roles and the actions the actor may take. */
export function UserCard({
  user,
  actor,
  onAction,
  resending,
}: {
  user: UserSummary;
  actor: Actor;
  onAction: (action: UserAction, user: UserSummary) => void;
  resending: boolean;
}) {
  const name = user.fullName;
  return (
    <li aria-label={name}>
      <Card className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 break-words font-semibold">{name}</p>
          <span
            className={cn(
              'shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium',
              badgeClass[user.status],
            )}
          >
            {statusLabels[user.status]}
          </span>
        </div>
        <p className="break-all text-sm text-muted-foreground">{user.email}</p>
        <div className="flex flex-wrap gap-1">
          {user.roles.map((role) => (
            <span key={role} className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium">
              {roleLabels[role]}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {can(actor, 'users.update') && (
            <Button
              variant="secondary"
              size="sm"
              aria-label={`Editar dados de ${name}`}
              onClick={() => onAction('edit', user)}
            >
              Editar dados
            </Button>
          )}
          {can(actor, 'users.setRoles') && (
            <Button
              variant="secondary"
              size="sm"
              aria-label={`Editar papéis de ${name}`}
              onClick={() => onAction('roles', user)}
            >
              Papéis
            </Button>
          )}
          {user.status === 'invited' && can(actor, 'users.invite') && (
            <Button
              variant="secondary"
              size="sm"
              aria-label={`Reenviar convite para ${name}`}
              disabled={resending}
              onClick={() => onAction('resend', user)}
            >
              Reenviar convite
            </Button>
          )}
          {user.status !== 'inactive' &&
            user.id !== actor.userId &&
            can(actor, 'users.deactivate') && (
              <Button
                variant="secondary"
                size="sm"
                aria-label={`Desativar ${name}`}
                onClick={() => onAction('deactivate', user)}
              >
                Desativar
              </Button>
            )}
          {user.status === 'inactive' && can(actor, 'users.reactivate') && (
            <Button
              variant="secondary"
              size="sm"
              aria-label={`Reativar ${name}`}
              onClick={() => onAction('reactivate', user)}
            >
              Reativar
            </Button>
          )}
        </div>
      </Card>
    </li>
  );
}
