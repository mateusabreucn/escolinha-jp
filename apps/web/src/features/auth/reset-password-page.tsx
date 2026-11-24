import { postApiAuthPasswordResetMutation } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { SetPasswordPage } from './set-password-page';

/** `/redefinir-senha#token=…`: choose a new password, then log in again (all sessions end). */
export function ResetPasswordPage() {
  const navigate = useNavigate();
  const reset = useMutation(postApiAuthPasswordResetMutation());

  return (
    <SetPasswordPage
      title="Redefinir senha"
      intro="Escolha uma nova senha para a sua conta."
      submitLabel="Redefinir senha"
      submit={async ({ token, password }) => {
        await reset.mutateAsync({ body: { token, password } });
        await navigate('/entrar', { replace: true, state: { notice: 'password-reset' } });
      }}
    />
  );
}
