import { patchApiUsersByIdMutation, type UserSummary } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/sonner';
import { messageForError } from '@/features/auth/api-error';
import { GENERIC_USER_ERROR, USER_ERROR_CODES } from './labels';
import { DialogActions, FormError } from './user-form-parts';
import { useInvalidateUsers } from './use-invalidate-users';

/** Edits the full name, and the login email while the user has not accepted the invite yet. */
export function EditUserDialog({ user, onClose }: { user: UserSummary; onClose: () => void }) {
  const invalidate = useInvalidateUsers();
  const emailEditable = user.status === 'invited';
  const [fullName, setFullName] = useState(user.fullName);
  const [email, setEmail] = useState(user.email);
  const [problem, setProblem] = useState<string | null>(null);
  const update = useMutation({
    ...patchApiUsersByIdMutation(),
    onSuccess: async (updated) => {
      toast.success(`Dados de ${updated.fullName} atualizados.`);
      await invalidate();
      onClose();
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    update.reset();
    const name = fullName.trim();
    const login = email.trim();
    if (name === '') return setProblem('Informe o nome completo.');
    if (emailEditable && login === '') return setProblem('Informe o e-mail.');
    setProblem(null);
    const body: { fullName?: string; email?: string } = {};
    if (name !== user.fullName) body.fullName = name;
    if (emailEditable && login !== user.email) body.email = login;
    if (Object.keys(body).length === 0) return onClose();
    update.mutate({ path: { id: user.id }, body });
  }

  const message =
    problem ??
    (update.isError ? messageForError(update.error, USER_ERROR_CODES, GENERIC_USER_ERROR) : null);

  return (
    <Dialog title="Editar dados" onClose={onClose}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="edit-name">Nome completo</Label>
          <Input
            id="edit-name"
            autoComplete="off"
            maxLength={200}
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="edit-email">E-mail</Label>
          <Input
            id="edit-email"
            type="email"
            inputMode="email"
            autoComplete="off"
            disabled={!emailEditable}
            aria-describedby="edit-email-hint"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <p id="edit-email-hint" className="text-sm text-muted-foreground">
            {emailEditable
              ? 'Corrija o e-mail antes de a pessoa aceitar o convite.'
              : 'O e-mail só pode ser alterado enquanto o convite não for aceito.'}
          </p>
        </div>
        {message && <FormError>{message}</FormError>}
        <DialogActions submitLabel="Salvar" pending={update.isPending} onCancel={onClose} />
      </form>
    </Dialog>
  );
}
