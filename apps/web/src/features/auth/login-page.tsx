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
import { toast } from '@/components/ui/sonner';
import { safeInternalPath } from '@/lib/safe-redirect';
import { forgetCachedUserUnless } from '@/features/attendance/offline-db';
import { messageForError } from './api-error';
import { AuthLayout } from './auth-layout';
import { FormError } from './auth-page';
import { emailError } from './email-error';
import { PasswordInput } from './password-input';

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
  const [errors, setErrors] = useState<{ email?: string | null; password?: string | null }>({});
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
    // A wrong password or a server error belongs to the whole attempt, not to a field: a toast.
    onError: (error) => toast.error(messageForError(error, SHOWN_CODES, GENERIC_ERROR)),
  });
  const notice = (location.state as { notice?: string } | null)?.notice;
  // After a password reset: a toast, once. The state is dropped so a reload does not repeat it.
  useEffect(() => {
    if (notice !== 'password-reset') return;
    toast.success('Senha alterada. Entre com a nova senha.', { id: 'password-reset' });
    void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [notice, navigate, location.pathname, location.search]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { elements } = event.currentTarget;
    const emailField = elements.namedItem('email') as HTMLInputElement;
    const passwordField = elements.namedItem('password') as HTMLInputElement;
    const found = {
      email: emailError(emailField),
      password: passwordField.validity.valueMissing ? 'Informe a sua senha.' : null,
    };
    setErrors(found);
    if (found.email) return emailField.focus();
    if (found.password) return passwordField.focus();
    login.mutate({ body: { email: email.trim(), password } });
  }

  if (session.checking) {
    return (
      <main className="p-4">
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      </main>
    );
  }
  if (session.user) return <Navigate to={returnPath} replace />;

  return (
    <AuthLayout title="Entrar">
      {/* `noValidate`: the browser's own rules still decide, the messages are ours. */}
      <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
        <div className="flex flex-col gap-2">
          <Label htmlFor="email">E-mail</Label>
          <Input
            id="email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoFocus
            required
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? 'email-error' : undefined}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setErrors((current) => ({ ...current, email: null }));
            }}
          />
          {errors.email && <FormError id="email-error">{errors.email}</FormError>}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="password">Senha</Label>
          <PasswordInput
            id="password"
            name="password"
            autoComplete="current-password"
            required
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? 'password-error' : undefined}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setErrors((current) => ({ ...current, password: null }));
            }}
          />
          {errors.password && <FormError id="password-error">{errors.password}</FormError>}
          <Button asChild variant="link" size="sm" className="self-end">
            <Link to="/esqueci-a-senha">Esqueci minha senha</Link>
          </Button>
        </div>
        <Button type="submit" disabled={login.isPending}>
          {login.isPending ? 'Entrando…' : 'Entrar'}
        </Button>
      </form>
    </AuthLayout>
  );
}
