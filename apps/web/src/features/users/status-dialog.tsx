import {
  postApiUsersByIdDeactivateMutation,
  postApiUsersByIdReactivateMutation,
  type UserSummary,
} from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { messageForError } from '@/features/auth/api-error';
import { GENERIC_USER_ERROR, USER_ERROR_CODES } from './labels';
import { FormError } from './user-form-parts';
import { useInvalidateUsers } from './use-invalidate-users';

const COPY = {
  deactivate: {
    title: (name: string) => `Desativar ${name}?`,
    text: 'A pessoa não poderá mais entrar e todas as sessões dela serão encerradas.',
    action: 'Desativar',
  },
  reactivate: {
    title: (name: string) => `Reativar ${name}?`,
    text: 'A pessoa poderá entrar de novo com a senha que já tem.',
    action: 'Reativar',
  },
};

/** Asks before deactivating or reactivating a user, and shows the API's message on a refusal. */
export function StatusDialog({
  kind,
  user,
  onClose,
}: {
  kind: 'deactivate' | 'reactivate';
  user: UserSummary;
  onClose: () => void;
}) {
  const invalidate = useInvalidateUsers();
  const deactivate = useMutation(postApiUsersByIdDeactivateMutation());
  const reactivate = useMutation(postApiUsersByIdReactivateMutation());
  const mutation = kind === 'deactivate' ? deactivate : reactivate;
  const copy = COPY[kind];

  function confirm() {
    mutation.mutate(
      { path: { id: user.id } },
      {
        onSuccess: () => {
          void invalidate();
          onClose();
        },
      },
    );
  }

  return (
    <Dialog role="alertdialog" title={copy.title(user.fullName)} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">{copy.text}</p>
        {mutation.isError && (
          <FormError>
            {messageForError(mutation.error, USER_ERROR_CODES, GENERIC_USER_ERROR)}
          </FormError>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" disabled={mutation.isPending} onClick={confirm}>
            {mutation.isPending ? 'Enviando…' : copy.action}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
