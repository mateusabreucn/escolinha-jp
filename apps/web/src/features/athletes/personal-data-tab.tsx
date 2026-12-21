import { patchApiAthletesByIdMutation, type AthleteProfile } from '@escolinha/api-client';
import { sexLabels, SEXES, type Actor } from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Controller, useForm, type Control } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DateField } from '@/components/ui/date-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { messageForError } from '@/features/auth/api-error';
import { maskCep, maskCpf, maskPhone } from '@/lib/masks';
import { stateOptions } from '@/lib/states';
import { editableFields } from './editable-fields';
import {
  buildUpdate,
  toFormValues,
  type Errors,
  type FieldName,
  type FormValues,
} from './form-values';
import { useInvalidateAthletes } from './hooks';
import { ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR } from './labels';

interface FieldProps {
  control: Control<FormValues>;
  name: Exclude<FieldName, 'imageConsent'>;
  label: string;
  error: string | undefined;
  readOnly?: boolean;
  hint?: string;
  type?: 'text' | 'email' | 'tel' | 'number';
  /** A date: typed as dd/mm/aaaa or picked from a calendar; the form keeps `YYYY-MM-DD`. */
  date?: boolean;
  inputMode?: 'numeric' | 'tel' | 'email' | 'text';
  autoComplete?: string;
  mask?: (value: string) => string;
  maxLength?: number;
  options?: readonly { value: string; label: string }[];
}

/** A visible label, the control and its error, linked with `aria-describedby`. */
function Field({
  control,
  name,
  label,
  error,
  readOnly = false,
  hint,
  type = 'text',
  date = false,
  inputMode,
  autoComplete,
  mask,
  maxLength,
  options,
}: FieldProps) {
  const id = `athlete-${name}`;
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Controller
        control={control}
        name={name}
        render={({ field }) =>
          options ? (
            <Select
              id={id}
              name={field.name}
              ref={field.ref}
              value={field.value}
              disabled={readOnly}
              aria-invalid={error !== undefined}
              aria-describedby={describedBy || undefined}
              onChange={(event) => field.onChange(event.target.value)}
              onBlur={field.onBlur}
            >
              <option value="">Selecione</option>
              {options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          ) : date ? (
            <DateField
              id={id}
              name={field.name}
              ref={field.ref}
              autoComplete={autoComplete}
              value={field.value}
              readOnly={readOnly}
              aria-invalid={error !== undefined}
              aria-describedby={describedBy || undefined}
              className={readOnly ? 'bg-muted' : undefined}
              onChange={(event) => field.onChange(event.target.value)}
              onBlur={field.onBlur}
            />
          ) : (
            <Input
              id={id}
              name={field.name}
              ref={field.ref}
              type={type}
              inputMode={inputMode}
              autoComplete={autoComplete}
              maxLength={maxLength}
              value={field.value}
              readOnly={readOnly}
              aria-invalid={error !== undefined}
              aria-describedby={describedBy || undefined}
              className={readOnly ? 'bg-muted' : undefined}
              onChange={(event) =>
                field.onChange(mask ? mask(event.target.value) : event.target.value)
              }
              onBlur={field.onBlur}
            />
          )
        }
      />
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-lg font-semibold">{title}</legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

const SEX_OPTIONS = SEXES.map((value) => ({ value, label: sexLabels[value] }));

const LOCKED_HINT = 'Somente a gestão altera este dado.';

/**
 * The "Dados" tab: personal data, contact, address, school, sizes and the emergency contact. A
 * field the person may not change is shown read-only and left out of the request, never sent with
 * its stored value (M4-D16, M4-D23).
 */
export function PersonalDataTab({ profile, actor }: { profile: AthleteProfile; actor: Actor }) {
  const allowed = editableFields(actor, profile);
  const invalidate = useInvalidateAthletes();
  const [errors, setErrors] = useState<Errors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const { control, handleSubmit, reset, formState } = useForm<FormValues>({
    defaultValues: toFormValues(profile),
  });
  const { dirtyFields } = formState;
  const save = useMutation({
    ...patchApiAthletesByIdMutation(),
    onSuccess: () => void invalidate(),
  });
  const locked = !allowed.personalData;

  const submit = handleSubmit((values) => {
    setNotice(null);
    save.reset();
    const { body, errors: found } = buildUpdate(values, dirtyFields, allowed);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (Object.keys(body).length === 0) {
      setNotice('Nenhuma alteração para salvar.');
      return;
    }
    save.mutate(
      { path: { id: profile.id }, body },
      {
        onSuccess: (updated) => {
          reset(toFormValues(updated));
          setNotice('Dados salvos.');
        },
      },
    );
  });

  return (
    <form
      noValidate
      aria-label="Dados pessoais"
      className="flex flex-col gap-6"
      onSubmit={(event) => void submit(event)}
    >
      <Section title="Identificação">
        <Field
          control={control}
          name="fullName"
          label="Nome completo"
          error={errors.fullName}
          readOnly={locked}
          autoComplete="name"
        />
        <Field
          control={control}
          name="cpf"
          label="CPF"
          error={errors.cpf}
          readOnly={locked || !allowed.lockedIdentity}
          hint={allowed.lockedIdentity ? undefined : LOCKED_HINT}
          inputMode="numeric"
          mask={maskCpf}
          maxLength={14}
        />
        <Field control={control} name="rg" label="RG" error={errors.rg} readOnly={locked} />
        <Field
          control={control}
          name="birthDate"
          label="Data de nascimento"
          error={errors.birthDate}
          date
          readOnly={locked || !allowed.lockedIdentity}
          hint={allowed.lockedIdentity ? undefined : LOCKED_HINT}
        />
        <Field
          control={control}
          name="sex"
          label="Sexo"
          error={errors.sex}
          options={SEX_OPTIONS}
          readOnly={locked}
        />
      </Section>
      <Section title="Contato">
        <Field
          control={control}
          name="phone"
          label="Telefone"
          error={errors.phone}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          mask={maskPhone}
          maxLength={15}
          readOnly={locked}
        />
        <Field
          control={control}
          name="contactEmail"
          label="E-mail de contato"
          error={errors.contactEmail}
          type="email"
          inputMode="email"
          autoComplete="email"
          readOnly={locked || !allowed.contactEmail}
          hint={
            allowed.contactEmail
              ? undefined
              : 'Somente o atleta e a gestão alteram o e-mail de contato.'
          }
        />
        <Field
          control={control}
          name="emergencyContactName"
          label="Contato de emergência"
          error={errors.emergencyContactName}
          readOnly={locked}
        />
        <Field
          control={control}
          name="emergencyContactPhone"
          label="Telefone do contato de emergência"
          error={errors.emergencyContactPhone}
          type="tel"
          inputMode="tel"
          mask={maskPhone}
          maxLength={15}
          readOnly={locked}
        />
      </Section>
      <Section title="Endereço">
        <Field
          control={control}
          name="addressZip"
          label="CEP"
          error={errors.addressZip}
          inputMode="numeric"
          autoComplete="postal-code"
          mask={maskCep}
          maxLength={9}
          readOnly={locked}
        />
        <Field
          control={control}
          name="addressStreet"
          label="Rua"
          error={errors.addressStreet}
          autoComplete="address-line1"
          readOnly={locked}
        />
        <Field
          control={control}
          name="addressNumber"
          label="Número"
          error={errors.addressNumber}
          readOnly={locked}
        />
        <Field
          control={control}
          name="addressComplement"
          label="Complemento"
          error={errors.addressComplement}
          readOnly={locked}
        />
        <Field
          control={control}
          name="addressDistrict"
          label="Bairro"
          error={errors.addressDistrict}
          readOnly={locked}
        />
        <Field
          control={control}
          name="addressCity"
          label="Cidade"
          error={errors.addressCity}
          autoComplete="address-level2"
          readOnly={locked}
        />
        <Field
          control={control}
          name="addressState"
          label="Estado"
          error={errors.addressState}
          options={stateOptions}
          readOnly={locked}
        />
      </Section>
      <Section title="Escola e tamanhos">
        <Field
          control={control}
          name="schoolName"
          label="Escola"
          error={errors.schoolName}
          readOnly={locked}
        />
        <Field
          control={control}
          name="schoolGrade"
          label="Série"
          error={errors.schoolGrade}
          readOnly={locked}
        />
        <Field
          control={control}
          name="shirtSize"
          label="Camiseta"
          error={errors.shirtSize}
          readOnly={locked}
        />
        <Field
          control={control}
          name="shortsSize"
          label="Bermuda"
          error={errors.shortsSize}
          readOnly={locked}
        />
        <Field
          control={control}
          name="shoeSize"
          label="Calçado"
          error={errors.shoeSize}
          inputMode="numeric"
          maxLength={2}
          readOnly={locked}
        />
      </Section>
      <ImageConsent
        control={control}
        allowed={allowed}
        readOnly={locked}
        stored={profile.imageConsent}
      />
      {save.isError && (
        <p role="alert" className="text-sm font-medium text-danger">
          {messageForError(save.error, ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR)}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm font-medium">
          {notice}
        </p>
      )}
      {!locked && (
        <div className="flex flex-col sm:flex-row">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Salvando…' : 'Salvar alterações'}
          </Button>
        </div>
      )}
    </form>
  );
}

function ImageConsent({
  control,
  allowed,
  readOnly,
  stored,
}: {
  control: Control<FormValues>;
  allowed: ReturnType<typeof editableFields>;
  readOnly: boolean;
  stored: boolean;
}) {
  // Not allowed to grant: an unset consent stays off, a given one can only be withdrawn.
  const disabled = readOnly || (!allowed.grantImageConsent && !stored);
  return (
    <div className="flex flex-col gap-1">
      <Controller
        control={control}
        name="imageConsent"
        render={({ field }) => (
          <label className="flex min-h-11 w-full cursor-pointer items-center gap-3 text-base">
            <Checkbox
              name={field.name}
              ref={field.ref}
              checked={field.value}
              disabled={disabled}
              aria-describedby={allowed.grantImageConsent ? undefined : 'athlete-imageConsent-hint'}
              onCheckedChange={field.onChange}
            />
            Autorizo o uso da imagem do atleta
          </label>
        )}
      />
      {!allowed.grantImageConsent && (
        <p id="athlete-imageConsent-hint" className="text-sm text-muted-foreground">
          Como o atleta é menor de 18 anos, quem autoriza o uso da imagem é o responsável. Aqui só
          dá para retirar a autorização.
        </p>
      )}
    </div>
  );
}
