import { putApiUsersByIdRolesMutation, type UserSummary } from '@escolinha/api-client';
import type { StoredRole } from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { toast } from '@/components/ui/sonner';
import { messageForError } from '@/features/auth/api-error';
import { GENERIC_USER_ERROR, USER_ERROR_CODES } from './labels';
import { DialogActions, FormError, RolesFieldset } from './user-form-parts';
import { useInvalidateUsers } from './use-invalidate-users';

export function EditRolesDialog({ user, onClose }: { user: UserSummary; onClose: () => void }) {
  const invalidate = useInvalidateUsers();
  const [roles, setRoles] = useState<StoredRole[]>(user.roles);
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    ...putApiUsersByIdRolesMutation(),
    onSuccess: async () => {
      toast.success(`Papéis de ${user.fullName} atualizados.`);
      await invalidate();
      onClose();
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    save.reset();
    if (roles.length === 0) return setProblem('Escolha pelo menos um papel.');
    setProblem(null);
    save.mutate({ path: { id: user.id }, body: { roles } });
  }

  const message =
    problem ??
    (save.isError ? messageForError(save.error, USER_ERROR_CODES, GENERIC_USER_ERROR) : null);

  return (
    <Dialog title="Editar papéis" onClose={onClose}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{user.fullName}</p>
        <RolesFieldset value={roles} onChange={setRoles} />
        {message && <FormError>{message}</FormError>}
        <DialogActions submitLabel="Salvar" pending={save.isPending} onCancel={onClose} />
      </form>
    </Dialog>
  );
}
