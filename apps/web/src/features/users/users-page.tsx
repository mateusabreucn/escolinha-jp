import {
  getApiUsersOptions,
  postApiUsersByIdInviteMutation,
  type UserSummary,
} from '@escolinha/api-client';
import { STORED_ROLES, can, type Actor, type StoredRole } from '@escolinha/shared';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { Plus, Users } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ListEmptyState } from '@/components/ui/empty-state';
import { FilterBar, FilterField } from '@/components/ui/filter-bar';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { toast } from '@/components/ui/sonner';
import { messageForError, readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { cn } from '@/lib/utils';
import { EditRolesDialog } from './edit-roles-dialog';
import { EditUserDialog } from './edit-user-dialog';
import { InviteDialog } from './invite-dialog';
import {
  GENERIC_USER_ERROR,
  USER_ERROR_CODES,
  USER_STATUSES,
  roleLabels,
  statusLabels,
  type UserStatus,
} from './labels';
import { StatusDialog } from './status-dialog';
import { UserCard, type UserAction } from './user-card';

const NO_ACCESS = 'Você não tem permissão para ver esta página.';
const PAGE_SIZE = 25;

type OpenDialog =
  { kind: 'invite' } | { kind: 'edit' | 'roles' | 'deactivate' | 'reactivate'; user: UserSummary };

function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

function UsersAdmin({ actor }: { actor: Actor }) {
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<StoredRole | ''>('');
  const [status, setStatus] = useState<UserStatus | ''>('');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const term = useDebounced(search.trim(), 300);

  const query = {
    page,
    pageSize: PAGE_SIZE,
    ...(term !== '' && { search: term }),
    ...(role !== '' && { role }),
    ...(status !== '' && { status }),
  };
  const list = useQuery({
    ...getApiUsersOptions({ query }),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const resend = useMutation(postApiUsersByIdInviteMutation());

  function onAction(action: UserAction, user: UserSummary) {
    if (action !== 'resend') {
      setDialog({ kind: action, user });
      return;
    }
    resend.mutate(
      { path: { id: user.id } },
      {
        onSuccess: () => toast.success(`Convite reenviado para ${user.fullName}.`),
        onError: (error) =>
          toast.error(messageForError(error, USER_ERROR_CODES, GENERIC_USER_ERROR)),
      },
    );
  }

  function clearFilters() {
    setSearch('');
    setRole('');
    setStatus('');
    setPage(1);
  }

  function changeFilter<T>(set: (value: T) => void) {
    return (value: T) => {
      set(value);
      setPage(1);
    };
  }

  const filtering = term !== '' || role !== '' || status !== '';
  const noResults = filtering && list.data?.users.length === 0;
  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  let body: ReactNode;
  if (list.isError) {
    const apiError = readApiError(list.error);
    body =
      apiError?.code === 'forbidden' ? (
        <p>{apiError.message}</p>
      ) : (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p>Não foi possível carregar os usuários.</p>
          <Button variant="secondary" onClick={() => void list.refetch()}>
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
  } else if (list.data.users.length === 0) {
    body = (
      <ListEmptyState
        icon={Users}
        title="Nenhum usuário ainda."
        description="Convide a primeira pessoa para dar acesso ao painel."
        hasActiveFilters={filtering}
        onClearFilters={clearFilters}
        action={
          can(actor, 'users.invite') && (
            <Button onClick={() => setDialog({ kind: 'invite' })}>
              <Plus aria-hidden="true" className="size-4" />
              Novo usuário
            </Button>
          )
        }
      />
    );
  } else {
    body = (
      <>
        <ul
          aria-label="Usuários"
          className={cn(
            'grid grid-cols-1 gap-3 md:grid-cols-2',
            list.isPlaceholderData && 'opacity-60',
          )}
        >
          {list.data.users.map((user) => (
            <UserCard
              key={user.id}
              user={user}
              actor={actor}
              onAction={onAction}
              resending={resend.isPending}
            />
          ))}
        </ul>
        {pages > 1 && (
          <nav aria-label="Páginas" className="flex items-center justify-between gap-3">
            <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Anterior
            </Button>
            <p className="text-sm text-muted-foreground">
              Página {page} de {pages}
            </p>
            <Button variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Próxima
            </Button>
          </nav>
        )}
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Usuários"
        actions={
          can(actor, 'users.invite') && (
            <Button onClick={() => setDialog({ kind: 'invite' })}>
              <Plus aria-hidden="true" className="size-4" />
              Novo usuário
            </Button>
          )
        }
      />
      <FilterBar
        search={
          <FilterField label="Buscar por nome ou e-mail" id="users-search">
            <Input
              id="users-search"
              type="search"
              autoComplete="off"
              maxLength={254}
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
        activeCount={(role !== '' ? 1 : 0) + (status !== '' ? 1 : 0)}
        searchActive={search !== ''}
        hideClear={noResults}
        onClear={clearFilters}
      >
        <FilterField label="Papel" id="users-role">
          <Select
            id="users-role"
            value={role}
            onChange={(event) => changeFilter(setRole)(event.target.value as StoredRole | '')}
          >
            <option value="">Todos</option>
            {STORED_ROLES.map((value) => (
              <option key={value} value={value}>
                {roleLabels[value]}
              </option>
            ))}
          </Select>
        </FilterField>
        <FilterField label="Situação" id="users-status">
          <Select
            id="users-status"
            value={status}
            onChange={(event) => changeFilter(setStatus)(event.target.value as UserStatus | '')}
          >
            <option value="">Todas</option>
            {USER_STATUSES.map((value) => (
              <option key={value} value={value}>
                {statusLabels[value]}
              </option>
            ))}
          </Select>
        </FilterField>
      </FilterBar>
      {body}
      {dialog?.kind === 'invite' && <InviteDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'edit' && (
        <EditUserDialog user={dialog.user} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'roles' && (
        <EditRolesDialog user={dialog.user} onClose={() => setDialog(null)} />
      )}
      {(dialog?.kind === 'deactivate' || dialog?.kind === 'reactivate') && (
        <StatusDialog kind={dialog.kind} user={dialog.user} onClose={() => setDialog(null)} />
      )}
    </>
  );
}

export function UsersPage() {
  const { actor, status } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'users.list');

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      {status === 'loading' ? (
        <>
          <PageHeader title="Usuários" />
          <p role="status" className="text-sm text-muted-foreground">
            Carregando…
          </p>
        </>
      ) : allowed ? (
        <UsersAdmin actor={actor} />
      ) : (
        <>
          <PageHeader title="Usuários" />
          <p>{NO_ACCESS}</p>
        </>
      )}
    </div>
  );
}
