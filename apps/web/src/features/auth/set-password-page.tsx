import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/sonner';
import { messageForError, readApiError } from './api-error';
import { AuthLayout } from './auth-layout';
import { BackToLogin, FormError } from './auth-page';
import {
  firstMissingRequirement,
  PasswordChecklist,
  REUSED_PASSWORD_MESSAGE,
} from './password-checklist';
import { PasswordInput } from './password-input';

const GENERIC_ERROR = 'Não foi possível salvar a senha agora. Tente novamente.';
/** About the password itself: shown in the form. Throttling and server errors are toasts. */
const FIELD_CODES = ['weak_password', 'validation_failed'];

/**
 * Reads `#token=…` (M3-D7) once, then removes the fragment from the address bar so the token
 * doesn't stay in the history or travel in a Referer.
 */
function useFragmentToken(): string | null {
  const { hash } = useLocation();
  const [token] = useState(() => new URLSearchParams(hash.replace(/^#/, '')).get('token') || null);
  useEffect(() => {
    if (window.location.hash === '') return;
    const { pathname, search } = window.location;
    window.history.replaceState(window.history.state, '', `${pathname}${search}`);
  }, []);
  return token;
}

interface SetPasswordPageProps {
  title: string;
  intro: string;
  submitLabel: string;
  /** Sends the token and the new password; throws the API error on failure. */
  submit: (input: { token: string; password: string }) => Promise<void>;
}

/** Shared by `/convite` and `/redefinir-senha`: new password twice, token from the fragment. */
export function SetPasswordPage({ title, intro, submitLabel, submit }: SetPasswordPageProps) {
  const token = useFragmentToken();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [mismatch, setMismatch] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invalidLink, setInvalidLink] = useState<string | null>(
    token ? null : 'Este link não é válido.',
  );

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!token) return;
    setError(null);
    const missing = firstMissingRequirement(password);
    if (missing) {
      setError(missing);
      return;
    }
    if (password !== confirmation) {
      setMismatch(true);
      return;
    }
    setMismatch(false);
    setPending(true);
    try {
      await submit({ token, password });
    } catch (caught) {
      const apiError = readApiError(caught);
      if (apiError?.code === 'invalid_token') setInvalidLink(apiError.message);
      else if (apiError?.code === 'password_reused') setError(REUSED_PASSWORD_MESSAGE);
      else if (apiError && FIELD_CODES.includes(apiError.code)) setError(apiError.message);
      else toast.error(messageForError(caught, ['rate_limited'], GENERIC_ERROR));
      setPending(false);
    }
  }

  if (invalidLink) {
    return (
      <AuthLayout title={title}>
        <div className="flex flex-col gap-4">
          <FormError>{invalidLink}</FormError>
          <Button asChild>
            <Link to="/esqueci-a-senha">Pedir um novo link</Link>
          </Button>
          <BackToLogin />
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={title}>
      <form className="flex flex-col gap-4" onSubmit={(event) => void onSubmit(event)}>
        <p className="text-sm text-muted-foreground">{intro}</p>
        <div className="flex flex-col gap-2">
          <Label htmlFor="new-password">Nova senha</Label>
          <PasswordInput
            id="new-password"
            autoComplete="new-password"
            required
            aria-invalid={Boolean(error)}
            aria-describedby={
              error ? 'password-requirements new-password-error' : 'password-requirements'
            }
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setError(null);
            }}
          />
          {error && <FormError id="new-password-error">{error}</FormError>}
          <PasswordChecklist id="password-requirements" password={password} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="confirm-password">Confirmar nova senha</Label>
          <PasswordInput
            id="confirm-password"
            autoComplete="new-password"
            required
            aria-invalid={mismatch}
            aria-describedby={mismatch ? 'confirm-password-error' : undefined}
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
          />
          {mismatch && <FormError id="confirm-password-error">As senhas não são iguais.</FormError>}
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? 'Salvando…' : submitLabel}
        </Button>
      </form>
    </AuthLayout>
  );
}
