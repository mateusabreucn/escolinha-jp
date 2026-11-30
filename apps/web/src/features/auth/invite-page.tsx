import { getApiAuthMeQueryKey, postApiAuthInviteAcceptMutation } from '@escolinha/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { SetPasswordPage } from './set-password-page';

/** `/convite#token=…`: the invited person chooses a password and is logged in. */
export function InvitePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const accept = useMutation(postApiAuthInviteAcceptMutation());

  return (
    <SetPasswordPage
      title="Criar senha"
      intro="Bem-vindo(a) à Escolinha JP. Crie uma senha para acessar o painel."
      submitLabel="Criar senha e entrar"
      submit={async ({ token, password }) => {
        await accept.mutateAsync({ body: { token, password } });
        // The answer is the short M3 shape, without `actingFor`: refetch `/auth/me` instead.
        await queryClient.invalidateQueries({
          queryKey: getApiAuthMeQueryKey(),
          refetchType: 'all',
        });
        await navigate('/', { replace: true });
      }}
    />
  );
}
