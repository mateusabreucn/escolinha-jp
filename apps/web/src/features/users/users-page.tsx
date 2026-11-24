import {
  getApiUsersOptions,
  postApiUsersByIdInviteMutation,
  type UserSummary,
} from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { messageForError, readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { cn } from '@/lib/utils';
import { EditRolesDialog } from './edit-roles-dialog';
import { EditUserDialog } from './edit-user-dialog';
import { InviteDialog } from './invite-dialog';
import {
  GENERIC_USER_ERROR,
  STORED_ROLES,
  USER_ERROR_CODES,
  USER_STATUSES,
  roleLabels,
  statusLabels,
  type StoredRole,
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

function Select({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        'min-h-11 w-full rounded-md border border-border bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        className,
      )}
      {...props}
    />
  );
}

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function UsersAdmin({ actor }: { actor: Actor }) {
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<StoredRole | ''>('');
  const [status, setStatus] = useState<UserStatus | ''>('');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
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
    setNotice(null);
    resend.mutate(
      { path: { id: user.id } },
      {
        onSuccess: () =>
          setNotice({ kind: 'success', text: `Convite reenviado para ${user.fullName}.` }),
        onError: (error) =>
          setNotice({
            kind: 'error',
            text: messageForError(error, USER_ERROR_CODES, GENERIC_USER_ERROR),
          }),
      },
    );
  }

  function changeFilter<T>(set: (value: T) => void) {
    return (value: T) => {
      set(value);
      setPage(1);
    };
  }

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
          <Button variant="outline" onClick={() => void list.refetch()}>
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
    body = <p className="text-muted-foreground">Nenhum usuário encontrado.</p>;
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
            <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Anterior
            </Button>
            <p className="text-sm text-muted-foreground">
              Página {page} de {pages}
            </p>
            <Button variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Próxima
            </Button>
          </nav>
        )}
      </>
    );
  }

  return (
    <>
      {can(actor, 'users.invite') && (
        <Button
          className="w-full sm:w-auto sm:self-start"
          onClick={() => setDialog({ kind: 'invite' })}
        >
          <Plus aria-hidden="true" className="size-4" />
          Novo usuário
        </Button>
      )}
      <form
        aria-label="Filtros"
        className="grid grid-cols-1 gap-3 sm:grid-cols-3"
        onSubmit={(event) => event.preventDefault()}
      >
        <Field label="Buscar por nome ou e-mail" id="users-search">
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
          />
        </Field>
        <Field label="Papel" id="users-role">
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
        </Field>
        <Field label="Situação" id="users-status">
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
        </Field>
      </form>
      {notice && (
        <p
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={cn(
            'text-sm font-medium',
            notice.kind === 'error' ? 'text-danger' : 'text-success',
          )}
        >
          {notice.text}
        </p>
      )}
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
      <h1 className="text-2xl font-semibold">Usuários</h1>
      {status === 'loading' ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : allowed ? (
        <UsersAdmin actor={actor} />
      ) : (
        <p>{NO_ACCESS}</p>
      )}
    </div>
  );
}
