import {
  deleteApiAuthSessionsByIdMutation,
  deleteApiAuthSessionsMutation,
  getApiAuthSessionsOptions,
  type GetApiAuthSessionsResponses,
} from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut, MonitorOff } from 'lucide-react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { DataList, RowAction, type DataColumn } from '@/components/ui/data-list';
import { EmptyState } from '@/components/ui/empty-state';
import { Page, PageColumns } from '@/components/ui/page';
import { StatusBadge } from '@/components/ui/status-badge';
import { toast } from '@/components/ui/sonner';
import { messageForError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { formatDateTime } from '@/lib/format-date-time';
import { CalendarFeedSection } from './calendar-feed-section';
import { ChangePasswordSection } from './change-password-section';
import { deviceLabel } from './device-label';
import { OwnPhotoActions } from './own-photo';
import { useOwnPhotoUrl, type PhotoUser } from './own-photo-state';

const GENERIC_ERROR = 'Não foi possível encerrar a sessão. Tente novamente.';
const NOT_INFORMED = 'Não informado';

function Profile({ user }: { user: PhotoUser }) {
  const photo = useOwnPhotoUrl(user);
  return (
    <section aria-labelledby="profile-title" className="flex flex-col gap-3">
      <h2 id="profile-title" className="text-lg font-semibold">
        Seus dados
      </h2>
      <div className="flex items-center gap-4">
        <Avatar src={photo} name={user.fullName} alt="Sua foto" className="size-20 text-2xl" />
        <dl className="flex min-w-0 flex-1 flex-col gap-3 text-sm">
          <div>
            <dt className="text-muted-foreground">Nome</dt>
            <dd className="break-words font-medium">{user.fullName}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">E-mail</dt>
            <dd className="break-all font-medium">{user.email}</dd>
          </div>
        </dl>
      </div>
      <OwnPhotoActions user={user} />
    </section>
  );
}

type AuthSession = GetApiAuthSessionsResponses[200]['sessions'][number];

const sessionColumns: DataColumn<AuthSession>[] = [
  {
    key: 'device',
    label: 'Dispositivo',
    width: '1.6fr',
    title: (session) => deviceLabel(session.userAgent),
    render: (session) => (
      <span className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 break-words font-semibold md:font-medium">
          {deviceLabel(session.userAgent)}
        </span>
        {session.current && (
          <StatusBadge status="active" className="whitespace-normal">
            Este dispositivo
          </StatusBadge>
        )}
      </span>
    ),
  },
  {
    key: 'ip',
    label: 'IP',
    width: '1fr',
    labelOnCard: true,
    render: (session) => session.ip ?? NOT_INFORMED,
  },
  {
    key: 'lastUse',
    label: 'Último uso',
    width: '1.2fr',
    labelOnCard: true,
    render: (session) => (session.lastUsedAt ? formatDateTime(session.lastUsedAt) : NOT_INFORMED),
  },
];

function Sessions({ actor }: { actor: Actor }) {
  const queryClient = useQueryClient();
  const sessions = useQuery({ ...getApiAuthSessionsOptions(), retry: false });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: [{ _id: 'getApiAuthSessions' }] });
  // On the hook and not on `mutate`: this runs even when the page was left while ending sessions.
  const refreshed = { onSuccess: () => void refresh() };
  const revokeOne = useMutation({ ...deleteApiAuthSessionsByIdMutation(), ...refreshed });
  const revokeOthers = useMutation({ ...deleteApiAuthSessionsMutation(), ...refreshed });
  const busy = revokeOne.isPending || revokeOthers.isPending;

  const settings = {
    onError: (caught: unknown) =>
      toast.error(messageForError(caught, ['forbidden', 'not_found'], GENERIC_ERROR)),
  };

  function endOne(id: string) {
    revokeOne.mutate(
      { path: { id } },
      {
        ...settings,
        onSuccess: () => toast.success('Sessão encerrada.'),
      },
    );
  }

  function endOthers() {
    revokeOthers.mutate(
      {},
      {
        ...settings,
        onSuccess: () => toast.success('Os outros dispositivos foram desconectados.'),
      },
    );
  }

  if (!can(actor, 'sessions.list', { userId: actor.userId })) return null;

  let body;
  if (sessions.isError) {
    body = (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p>Não foi possível carregar suas sessões.</p>
        <Button variant="secondary" onClick={() => void sessions.refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  } else if (sessions.isPending) {
    body = (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    );
  } else if (sessions.data.sessions.length === 0) {
    body = <EmptyState icon={MonitorOff} title="Nenhuma sessão ativa." />;
  } else {
    const hasOthers = sessions.data.sessions.some((s) => !s.current);
    body = (
      <>
        <DataList
          label="Sessões"
          columns={sessionColumns}
          items={sessions.data.sessions}
          getKey={(session) => session.id}
          getLabel={(session) => deviceLabel(session.userAgent)}
          actions={(session) =>
            !session.current && (
              <RowAction
                label="Encerrar"
                ariaLabel={`Encerrar sessão: ${deviceLabel(session.userAgent)}, último uso ${
                  session.lastUsedAt ? formatDateTime(session.lastUsedAt) : 'não informado'
                }`}
                icon={LogOut}
                disabled={busy}
                onClick={() => endOne(session.id)}
              />
            )
          }
          actionsWidth="6rem"
        />
        <Button
          variant="secondary"
          className="w-full sm:w-auto sm:self-start"
          disabled={busy || !hasOthers}
          onClick={endOthers}
        >
          Sair de todos os outros dispositivos
        </Button>
      </>
    );
  }

  return (
    <section aria-labelledby="sessions-title" className="flex flex-col gap-3">
      <h2 id="sessions-title" className="text-lg font-semibold">
        Onde você está conectado
      </h2>
      {body}
    </section>
  );
}

/** "Minha conta": the photo, name and email (read-only), the password and the user's own sessions. */
export function AccountPage() {
  const { actor, user, status } = useCurrentActor();

  return (
    <Page title="Minha conta">
      {status === 'loading' || !user || !actor ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : (
        <>
          <PageColumns className="gap-y-8">
            <div className="flex min-w-0 flex-col gap-8">
              <Profile user={user} />
              <ChangePasswordSection expiresAt={user.passwordExpiresAt} />
            </div>
            {can(actor, 'calendarFeed.manage') && <CalendarFeedSection />}
          </PageColumns>
          <div className="mt-4">
            <Sessions actor={actor} />
          </div>
        </>
      )}
    </Page>
  );
}
