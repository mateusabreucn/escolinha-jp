import {
  patchApiAthletesByIdGuardiansByPersonIdMutation,
  type Guardian,
} from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { messageForError } from '@/features/auth/api-error';
import { maskPhone } from '@/lib/masks';
import { useInvalidateAthletes } from './hooks';
import { ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR } from './labels';
import { FormField } from './tab-states';

const digits = (value: string) => value.replace(/\D/g, '');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface FieldErrors {
  contactEmail?: string;
  phone?: string;
}

/**
 * Management corrects a guardian's stored email and phone (M4-D26). Only the changed fields are
 * sent. An empty email clears it; the phone cannot be cleared, so an emptied one is refused here,
 * like the athlete's phone in "Dados pessoais". The login email is never touched.
 */
export function EditGuardianContactDialog({
  athleteId,
  guardian,
  onClose,
  onSaved,
}: {
  athleteId: string;
  guardian: Guardian;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [email, setEmail] = useState(guardian.contactEmail ?? '');
  const [phone, setPhone] = useState(maskPhone(guardian.phone ?? ''));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [unchanged, setUnchanged] = useState(false);
  const invalidate = useInvalidateAthletes();
  const save = useMutation({
    ...patchApiAthletesByIdGuardiansByPersonIdMutation(),
    onSuccess: () => void invalidate(),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setUnchanged(false);
    const found: FieldErrors = {};
    const body: { contactEmail?: string | null; phone?: string } = {};

    const nextEmail = email.trim().toLowerCase();
    if (nextEmail !== '' && !(EMAIL.test(nextEmail) && nextEmail.length <= 254)) {
      found.contactEmail = 'Informe um e-mail válido.';
    } else if (nextEmail !== (guardian.contactEmail ?? '')) {
      body.contactEmail = nextEmail === '' ? null : nextEmail;
    }

    const nextPhone = digits(phone);
    if (nextPhone !== digits(guardian.phone ?? '')) {
      if (nextPhone.length === 10 || nextPhone.length === 11) body.phone = nextPhone;
      else found.phone = 'Informe um telefone com DDD.';
    }

    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (Object.keys(body).length === 0) {
      setUnchanged(true);
      return;
    }
    save.mutate(
      { path: { id: athleteId, personId: guardian.personId }, body },
      { onSuccess: onSaved },
    );
  }

  return (
    <Dialog title="Editar contato" onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-3">
        <p className="text-sm">
          Contato de <strong>{guardian.fullName}</strong>. A mudança vale para todos os atletas
          ligados a esta pessoa.
        </p>
        <FormField
          id="guardian-contact-email"
          label="E-mail"
          error={errors.contactEmail}
          hint="O convite para entrar no sistema vai para este e-mail. Não muda o e-mail de login de quem já tem acesso."
        >
          {(describedBy) => (
            <Input
              id="guardian-contact-email"
              type="email"
              inputMode="email"
              autoComplete="off"
              value={email}
              aria-invalid={errors.contactEmail !== undefined}
              aria-describedby={describedBy}
              onChange={(event) => setEmail(event.target.value)}
            />
          )}
        </FormField>
        <FormField id="guardian-contact-phone" label="Telefone" error={errors.phone}>
          {(describedBy) => (
            <Input
              id="guardian-contact-phone"
              type="tel"
              inputMode="tel"
              maxLength={15}
              value={phone}
              aria-invalid={errors.phone !== undefined}
              aria-describedby={describedBy}
              onChange={(event) => setPhone(maskPhone(event.target.value))}
            />
          )}
        </FormField>
        {unchanged && (
          <p role="status" className="text-sm">
            Nenhuma alteração para salvar.
          </p>
        )}
        {save.isError && (
          <p role="alert" className="text-sm font-medium text-danger">
            {messageForError(save.error, ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR)}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
