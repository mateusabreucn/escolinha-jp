import { postApiUsersMutation } from '@escolinha/api-client';
import type { StoredRole } from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/sonner';
import { messageForError } from '@/features/auth/api-error';
import { GENERIC_USER_ERROR, USER_ERROR_CODES } from './labels';
import { DialogActions, FormError, RolesFieldset } from './user-form-parts';
import { useInvalidateUsers } from './use-invalidate-users';

export function InviteDialog({ onClose }: { onClose: () => void }) {
  const invalidate = useInvalidateUsers();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<StoredRole[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const create = useMutation({
    ...postApiUsersMutation(),
    onSuccess: async (invited) => {
      toast.success(`Convite enviado para ${invited.fullName}.`);
      await invalidate();
      onClose();
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    create.reset();
    const name = fullName.trim();
    const login = email.trim();
    if (name === '') return setProblem('Informe o nome completo.');
    if (login === '') return setProblem('Informe o e-mail.');
    if (roles.length === 0) return setProblem('Escolha pelo menos um papel.');
    setProblem(null);
    create.mutate({ body: { fullName: name, email: login, roles } });
  }

  const message =
    problem ??
    (create.isError ? messageForError(create.error, USER_ERROR_CODES, GENERIC_USER_ERROR) : null);

  return (
    <Dialog title="Convidar usuário" onClose={onClose}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          A pessoa recebe um e-mail para criar a senha e entrar.
        </p>
        <div className="flex flex-col gap-1">
          <Label htmlFor="invite-name">Nome completo</Label>
          <Input
            id="invite-name"
            autoComplete="off"
            maxLength={200}
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="invite-email">E-mail</Label>
          <Input
            id="invite-email"
            type="email"
            inputMode="email"
            autoComplete="off"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <RolesFieldset value={roles} onChange={setRoles} />
        {message && <FormError>{message}</FormError>}
        <DialogActions submitLabel="Enviar convite" pending={create.isPending} onCancel={onClose} />
      </form>
    </Dialog>
  );
}
