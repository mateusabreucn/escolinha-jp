import {
  deleteApiAuthSessionsByIdMutation,
  deleteApiAuthSessionsMutation,
  getApiAuthSessionsOptions,
  type CurrentUser,
} from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { messageForError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { formatDateTime } from '@/lib/format-date-time';
import { CalendarFeedSection } from './calendar-feed-section';
import { deviceLabel } from './device-label';

const GENERIC_ERROR = 'Não foi possível encerrar a sessão. Tente novamente.';
const NOT_INFORMED = 'Não informado';

function Profile({ user }: { user: CurrentUser }) {
  return (
    <Card>
      <CardTitle>Seus dados</CardTitle>
      <dl className="mt-2 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Nome</dt>
          <dd className="break-words font-medium">{user.fullName}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">E-mail</dt>
          <dd className="break-all font-medium">{user.email}</dd>
        </div>
      </dl>
    </Card>
  );
}

function Sessions({ actor }: { actor: Actor }) {
  const queryClient = useQueryClient();
  const sessions = useQuery({ ...getApiAuthSessionsOptions(), retry: false });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: [{ _id: 'getApiAuthSessions' }] });
  // On the hook and not on `mutate`: this runs even when the page was left while ending sessions.
  const refreshed = { onSuccess: () => void refresh() };
  const revokeOne = useMutation({ ...deleteApiAuthSessionsByIdMutation(), ...refreshed });
  const revokeOthers = useMutation({ ...deleteApiAuthSessionsMutation(), ...refreshed });
  const busy = revokeOne.isPending || revokeOthers.isPending;

  const settings = {
    onMutate: () => {
      setError(null);
      setNotice(null);
    },
    onError: (caught: unknown) =>
      setError(messageForError(caught, ['forbidden', 'not_found'], GENERIC_ERROR)),
  };

  function endOne(id: string) {
    revokeOne.mutate(
      { path: { id } },
      {
        ...settings,
        onSuccess: () => setNotice('Sessão encerrada.'),
      },
    );
  }

  function endOthers() {
    revokeOthers.mutate(
      {},
      {
        ...settings,
        onSuccess: () => setNotice('Os outros dispositivos foram desconectados.'),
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
    body = <p className="text-muted-foreground">Nenhuma sessão ativa.</p>;
  } else {
    const hasOthers = sessions.data.sessions.some((s) => !s.current);
    body = (
      <>
        <ul className="flex flex-col gap-3">
          {sessions.data.sessions.map((session) => {
            const device = deviceLabel(session.userAgent);
            const lastUse = session.lastUsedAt
              ? formatDateTime(session.lastUsedAt)
              : 'não informado';
            return (
              <li key={session.id} aria-label={device}>
                <Card className="flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 break-words font-semibold">{device}</p>
                    {session.current && (
                      <span className="shrink-0 rounded-full border border-success px-2 py-0.5 text-xs font-medium text-success">
                        Este dispositivo
                      </span>
                    )}
                  </div>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                    <dt className="text-muted-foreground">IP</dt>
                    <dd className="break-all">{session.ip ?? NOT_INFORMED}</dd>
                    <dt className="text-muted-foreground">Último uso</dt>
                    <dd>
                      {session.lastUsedAt ? formatDateTime(session.lastUsedAt) : NOT_INFORMED}
                    </dd>
                  </dl>
                  {!session.current && (
                    <Button
                      variant="secondary"
                      className="self-start"
                      aria-label={`Encerrar sessão: ${device}, último uso ${lastUse}`}
                      disabled={busy}
                      onClick={() => endOne(session.id)}
                    >
                      Encerrar
                    </Button>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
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
      {error && (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm font-medium text-success">
          {notice}
        </p>
      )}
      {body}
    </section>
  );
}

/** "Minha conta": the signed-in user's name and email (read-only) and their own sessions. */
export function AccountPage() {
  const { actor, user, status } = useCurrentActor();

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Minha conta</h1>
      {status === 'loading' || !user || !actor ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : (
        <>
          <Profile user={user} />
          {can(actor, 'calendarFeed.manage') && <CalendarFeedSection />}
          <Sessions actor={actor} />
        </>
      )}
    </div>
  );
}
