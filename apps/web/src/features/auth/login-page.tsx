import {
  getApiAuthMe,
  getApiAuthMeQueryKey,
  postApiAuthLoginMutation,
  type CurrentUser,
} from '@escolinha/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { safeInternalPath } from '@/lib/safe-redirect';
import { forgetCachedUserUnless } from '@/features/attendance/offline-db';
import { messageForError } from './api-error';
import { AuthPage, FormError } from './auth-page';

const GENERIC_ERROR = 'Não foi possível entrar agora. Tente novamente.';
const SHOWN_CODES = ['invalid_credentials', 'rate_limited'];

/**
 * Asks the API, never the query cache, whether a session already exists: the cache is cleared by
 * `PublicLayout` and may hold the previous user right after "Sair" or an expired session, so
 * trusting it would send the user back to `/` in a loop. Any failure (401, network) shows the form.
 * A 401 also ends the user remembered on this phone: no protected screen is mounted here to do it,
 * and nothing may open offline after a 401 (M6-D6).
 */
function useExistingSession() {
  const [state, setState] = useState<{ checking: boolean; user: CurrentUser | null }>({
    checking: true,
    user: null,
  });
  useEffect(() => {
    let cancelled = false;
    void getApiAuthMe()
      .then(({ data, response }) => {
        if (response?.status === 401) void forgetCachedUserUnless(null).catch(() => undefined);
        return data ?? null;
      })
      .catch(() => null)
      .then((user) => {
        if (!cancelled) setState({ checking: false, user });
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}

export function LoginPage() {
  const session = useExistingSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const returnPath = safeInternalPath(searchParams.get('voltar')) ?? '/';
  const login = useMutation({
    ...postApiAuthLoginMutation(),
    // The login answers with the short M3 shape, without `actingFor`: refetch `/auth/me` for the
    // full one before leaving, so the context switcher is there on the first screen.
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: getApiAuthMeQueryKey(), refetchType: 'all' });
      void navigate(returnPath, { replace: true });
    },
  });
  const notice = (location.state as { notice?: string } | null)?.notice;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    login.mutate({ body: { email: email.trim(), password } });
  }

  if (session.checking) {
    return (
      <p role="status" className="p-4 text-sm text-muted-foreground">
        Carregando…
      </p>
    );
  }
  if (session.user) return <Navigate to={returnPath} replace />;

  return (
    <AuthPage title="Entrar">
      <form className="flex flex-col gap-4" onSubmit={onSubmit}>
        {notice === 'password-reset' && (
          <p role="status" className="text-sm font-medium text-success">
            Senha alterada. Entre com a nova senha.
          </p>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor="email">E-mail</Label>
          <Input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="password">Senha</Label>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
        {login.isError && (
          <FormError>{messageForError(login.error, SHOWN_CODES, GENERIC_ERROR)}</FormError>
        )}
        <Button type="submit" disabled={login.isPending}>
          {login.isPending ? 'Entrando…' : 'Entrar'}
        </Button>
        <Link
          to="/esqueci-a-senha"
          className="flex min-h-11 items-center justify-center text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Esqueci minha senha
        </Link>
      </form>
    </AuthPage>
  );
}
