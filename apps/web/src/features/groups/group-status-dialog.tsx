import {
  postApiGroupsByIdDeactivateMutation,
  postApiGroupsByIdReactivateMutation,
  type Group,
} from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { groupErrorMessage } from './labels';
import { FormError } from './ui-parts';
import { useInvalidateGroups } from './use-groups';

const COPY = {
  deactivate: {
    title: (name: string) => `Desativar ${name}?`,
    text: 'Os atletas e o histórico continuam no grupo, mas ele sai das listas e não recebe novos treinos.',
    action: 'Desativar',
  },
  reactivate: {
    title: (name: string) => `Reativar ${name}?`,
    text: 'O grupo volta às listas e pode receber atletas e treinos de novo.',
    action: 'Reativar',
  },
};

/** Asks before deactivating or reactivating a group, and shows the refusal in Portuguese. */
export function GroupStatusDialog({
  kind,
  group,
  onDone,
  onClose,
}: {
  kind: 'deactivate' | 'reactivate';
  group: Group;
  onDone: () => void;
  onClose: () => void;
}) {
  const invalidate = useInvalidateGroups();
  // On the hook and not on `mutate`: this runs even when the dialog was closed while sending.
  const refresh = { onSuccess: () => void invalidate() };
  const deactivate = useMutation({ ...postApiGroupsByIdDeactivateMutation(), ...refresh });
  const reactivate = useMutation({ ...postApiGroupsByIdReactivateMutation(), ...refresh });
  const mutation = kind === 'deactivate' ? deactivate : reactivate;
  const copy = COPY[kind];

  function confirm() {
    mutation.mutate(
      { path: { id: group.id } },
      {
        // Skipped for a closed dialog: the confirmation belongs to it.
        onSuccess: () => {
          onDone();
          onClose();
        },
      },
    );
  }

  return (
    <Dialog role="alertdialog" title={copy.title(group.name)} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">{copy.text}</p>
        {mutation.isError && <FormError>{groupErrorMessage(mutation.error)}</FormError>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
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
