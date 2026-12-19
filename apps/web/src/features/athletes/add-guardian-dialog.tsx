import {
  postApiAthletesByIdGuardiansMutation,
  type GuardianLinkResult,
} from '@escolinha/api-client';
import {
  GUARDIAN_RELATIONSHIPS,
  guardianRelationshipLabels,
  isValidCpf,
  type GuardianRelationship,
} from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { messageForError } from '@/features/auth/api-error';
import { maskCpf, maskPhone } from '@/lib/masks';
import { useInvalidateAthletes } from './hooks';
import { ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR } from './labels';
import { FormField } from './tab-states';

interface FieldErrors {
  cpf?: string;
  fullName?: string;
  relationship?: string;
  contactEmail?: string;
}

const digits = (value: string) => value.replace(/\D/g, '');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Management links a guardian by CPF (M4-D8): an existing person is linked as stored. */
export function AddGuardianDialog({
  athleteId,
  onClose,
  onLinked,
}: {
  athleteId: string;
  onClose: () => void;
  onLinked: (result: GuardianLinkResult) => void;
}) {
  const [cpf, setCpf] = useState('');
  const [fullName, setFullName] = useState('');
  const [relationship, setRelationship] = useState<GuardianRelationship | ''>('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const invalidate = useInvalidateAthletes();
  const link = useMutation({
    ...postApiAthletesByIdGuardiansMutation(),
    onSuccess: () => void invalidate(),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const found: FieldErrors = {};
    if (!isValidCpf(digits(cpf))) found.cpf = 'CPF inválido.';
    if (fullName.trim() === '') found.fullName = 'Informe o nome.';
    if (relationship === '') found.relationship = 'Escolha o parentesco.';
    if (email.trim() !== '' && !EMAIL.test(email.trim())) found.contactEmail = 'E-mail inválido.';
    setErrors(found);
    if (Object.keys(found).length > 0 || relationship === '') return;

    link.mutate(
      {
        path: { id: athleteId },
        body: {
          cpf: digits(cpf),
          fullName: fullName.trim(),
          relationship,
          ...(digits(phone) !== '' && { phone: digits(phone) }),
          ...(email.trim() !== '' && { contactEmail: email.trim() }),
          ...(isPrimary && { isPrimary: true }),
        },
      },
      { onSuccess: onLinked },
    );
  }

  return (
    <Dialog title="Adicionar responsável" onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-3">
        <FormField id="guardian-cpf" label="CPF" error={errors.cpf}>
          {(describedBy) => (
            <Input
              id="guardian-cpf"
              inputMode="numeric"
              maxLength={14}
              value={cpf}
              aria-invalid={errors.cpf !== undefined}
              aria-describedby={describedBy}
              onChange={(event) => setCpf(maskCpf(event.target.value))}
            />
          )}
        </FormField>
        <FormField id="guardian-name" label="Nome completo" error={errors.fullName}>
          {(describedBy) => (
            <Input
              id="guardian-name"
              autoComplete="off"
              maxLength={120}
              value={fullName}
              aria-invalid={errors.fullName !== undefined}
              aria-describedby={describedBy}
              onChange={(event) => setFullName(event.target.value)}
            />
          )}
        </FormField>
        <FormField id="guardian-relationship" label="Parentesco" error={errors.relationship}>
          {(describedBy) => (
            <Select
              id="guardian-relationship"
              value={relationship}
              aria-invalid={errors.relationship !== undefined}
              aria-describedby={describedBy}
              onChange={(event) => setRelationship(event.target.value as GuardianRelationship | '')}
            >
              <option value="">Selecione</option>
              {GUARDIAN_RELATIONSHIPS.map((value) => (
                <option key={value} value={value}>
                  {guardianRelationshipLabels[value]}
                </option>
              ))}
            </Select>
          )}
        </FormField>
        <FormField id="guardian-phone" label="Telefone">
          {(describedBy) => (
            <Input
              id="guardian-phone"
              type="tel"
              inputMode="tel"
              maxLength={15}
              value={phone}
              aria-describedby={describedBy}
              onChange={(event) => setPhone(maskPhone(event.target.value))}
            />
          )}
        </FormField>
        <FormField
          id="guardian-email"
          label="E-mail"
          error={errors.contactEmail}
          hint="O convite para entrar no sistema vai para este e-mail."
        >
          {(describedBy) => (
            <Input
              id="guardian-email"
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
        <label className="flex min-h-11 w-full cursor-pointer items-center gap-3 text-base">
          <input
            type="checkbox"
            checked={isPrimary}
            className="size-5"
            onChange={(event) => setIsPrimary(event.target.checked)}
          />
          Responsável principal
        </label>
        {link.isError && (
          <p role="alert" className="text-sm font-medium text-danger">
            {messageForError(link.error, ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR)}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={link.isPending}>
            {link.isPending ? 'Adicionando…' : 'Adicionar'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
