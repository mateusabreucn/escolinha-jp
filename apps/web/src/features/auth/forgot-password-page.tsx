import { postApiAuthPasswordForgotMutation } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/sonner';
import { messageForError, readApiError } from './api-error';
import { AuthLayout } from './auth-layout';
import { BackToLogin, FormError } from './auth-page';
import { emailError } from './email-error';

const SUCCESS =
  'Se houver uma conta com este e-mail, enviaremos as instruções para redefinir a senha.';
const GENERIC_ERROR = 'Não foi possível enviar agora. Tente novamente.';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const forgot = useMutation({
    ...postApiAuthPasswordForgotMutation(),
    onError: (error) => {
      // Only a network failure or a 429 reaches the user: the other answers count as sent.
      if (!isNotRateLimited(error))
        toast.error(messageForError(error, ['rate_limited'], GENERIC_ERROR));
    },
  });

  // The answer must not depend on whether the email has an account (M3-D8), so any answer from the
  // API except "too many requests" counts as sent. Only a network failure or a 429 is an error.
  const sent = forgot.isSuccess || (forgot.isError && isNotRateLimited(forgot.error));

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const field = event.currentTarget.elements.namedItem('email') as HTMLInputElement;
    const found = emailError(field);
    setError(found);
    if (found) return field.focus();
    forgot.mutate({ body: { email: email.trim() } });
  }

  return (
    <AuthLayout title="Esqueci minha senha">
      {sent ? (
        <div className="flex flex-col gap-2">
          <p role="status" className="text-sm">
            {SUCCESS}
          </p>
          <BackToLogin />
        </div>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
          <p className="text-sm text-muted-foreground">
            Informe o e-mail da sua conta para receber um link de redefinição.
          </p>
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">E-mail</Label>
            <Input
              id="email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'email-error' : undefined}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                setError(null);
              }}
            />
            {error && <FormError id="email-error">{error}</FormError>}
          </div>
          <Button type="submit" disabled={forgot.isPending}>
            {forgot.isPending ? 'Enviando…' : 'Enviar instruções'}
          </Button>
          <BackToLogin />
        </form>
      )}
    </AuthLayout>
  );
}

function isNotRateLimited(error: unknown): boolean {
  const apiError = readApiError(error);
  return apiError !== null && apiError.code !== 'rate_limited';
}
