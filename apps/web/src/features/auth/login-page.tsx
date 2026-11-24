import {
  getApiAuthMeQueryKey,
  postApiAuthLoginMutation,
  type CurrentUser,
} from '@escolinha/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { safeInternalPath } from '@/lib/safe-redirect';
import { messageForError } from './api-error';
import { AuthPage, FormError } from './auth-page';

const GENERIC_ERROR = 'Não foi possível entrar agora. Tente novamente.';
const SHOWN_CODES = ['invalid_credentials', 'rate_limited'];

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const login = useMutation({
    ...postApiAuthLoginMutation(),
    onSuccess: (user: CurrentUser) => {
      queryClient.setQueryData(getApiAuthMeQueryKey(), user);
      void navigate(safeInternalPath(searchParams.get('voltar')) ?? '/', { replace: true });
    },
  });
  const notice = (location.state as { notice?: string } | null)?.notice;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    login.mutate({ body: { email: email.trim(), password } });
  }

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
