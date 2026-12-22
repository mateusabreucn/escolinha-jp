import { getApiAuthMeQueryKey, postApiAuthPasswordChange } from '@escolinha/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type Ref } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/sonner';
import { messageForError, readApiError } from './api-error';
import { FormError } from './auth-page';
import {
  firstMissingRequirement,
  PasswordChecklist,
  REUSED_PASSWORD_MESSAGE,
} from './password-checklist';
import { PasswordInput } from './password-input';
import { applyPasswordChange } from './password-session';

const GENERIC_ERROR = 'Não foi possível alterar a senha agora. Tente novamente.';

const EMPTY = { current: '', next: '', confirmation: '' };
type Field = keyof typeof EMPTY;
type Errors = Partial<Record<Field, string | null>>;

function check({ current, next, confirmation }: typeof EMPTY): Errors {
  return {
    current: current ? null : 'Informe a sua senha atual.',
    next: next ? firstMissingRequirement(next) : 'Informe a nova senha.',
    confirmation: !confirmation
      ? 'Confirme a nova senha.'
      : confirmation !== next
        ? 'As senhas não são iguais.'
        : null,
  };
}

interface ChangePasswordFormProps {
  /** The current password field, for whoever sends the user to the form. */
  currentRef?: Ref<HTMLInputElement>;
  /** After the change is accepted. */
  onChanged?: () => void;
  /** `secondary` where the screen already has its primary action. */
  submitVariant?: 'primary' | 'secondary';
}

/**
 * Changes the signed-in user's password, in "Minha conta" and on the expired password screen. The
 * passwords live only in this form's state: the request is not a TanStack mutation, whose cache
 * would keep what was sent.
 */
export function ChangePasswordForm({
  currentRef,
  onChanged,
  submitVariant = 'primary',
}: ChangePasswordFormProps) {
  const queryClient = useQueryClient();
  const [fields, setFields] = useState(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState(false);

  const fieldProps = (name: Field, describedBy?: string) => ({
    id: `${name}-password`,
    name,
    required: true,
    value: fields[name],
    'aria-invalid': Boolean(errors[name]),
    'aria-describedby':
      [describedBy, errors[name] ? `${name}-password-error` : null].filter(Boolean).join(' ') ||
      undefined,
    onChange: (event: { target: { value: string } }) => {
      const { value } = event.target;
      setFields((typed) => ({ ...typed, [name]: value }));
      setErrors((current) => ({ ...current, [name]: null }));
    },
  });

  const fieldError = (name: Field) =>
    errors[name] && <FormError id={`${name}-password-error`}>{errors[name]}</FormError>;

  function showApiError(caught: unknown) {
    const apiError = readApiError(caught);
    switch (apiError?.code) {
      case 'invalid_credentials':
        return setErrors({ current: 'Senha atual incorreta.' });
      case 'password_reused':
        return setErrors({ next: REUSED_PASSWORD_MESSAGE });
      case 'weak_password':
      case 'validation_failed':
        return setErrors({ next: apiError.message });
      // The session ended: asking who is signed in again sends the user to the login.
      case 'unauthorized':
        return void queryClient.invalidateQueries({ queryKey: getApiAuthMeQueryKey() });
      default:
        return void toast.error(messageForError(caught, ['rate_limited'], GENERIC_ERROR));
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = check(fields);
    setErrors(found);
    const invalid = (Object.keys(EMPTY) as Field[]).find((name) => found[name]);
    if (invalid) {
      (event.currentTarget.elements.namedItem(invalid) as HTMLInputElement).focus();
      return;
    }
    setPending(true);
    try {
      const { data } = await postApiAuthPasswordChange({
        body: { currentPassword: fields.current, newPassword: fields.next },
        throwOnError: true,
      });
      setFields(EMPTY);
      toast.success('Senha alterada.');
      onChanged?.();
      await applyPasswordChange(queryClient, data.passwordExpiresAt);
    } catch (caught) {
      showApiError(caught);
    }
    setPending(false);
  }

  return (
    // `noValidate`: the messages under the fields are ours, not the browser's.
    <form className="flex flex-col gap-4" onSubmit={(event) => void onSubmit(event)} noValidate>
      <div className="flex flex-col gap-2">
        <Label htmlFor="current-password">Senha atual</Label>
        <PasswordInput
          {...fieldProps('current')}
          ref={currentRef}
          autoComplete="current-password"
        />
        {fieldError('current')}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="next-password">Nova senha</Label>
        <PasswordInput
          {...fieldProps('next', 'password-requirements')}
          autoComplete="new-password"
        />
        {fieldError('next')}
        <PasswordChecklist id="password-requirements" password={fields.next} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="confirmation-password">Confirmar nova senha</Label>
        <PasswordInput {...fieldProps('confirmation')} autoComplete="new-password" />
        {fieldError('confirmation')}
      </div>
      <Button type="submit" variant={submitVariant} disabled={pending}>
        {pending ? 'Salvando…' : 'Salvar nova senha'}
      </Button>
    </form>
  );
}
