import type { AthleteProfile, PatchApiAthletesByIdData } from '@escolinha/api-client';
import { SEXES, isValidCpf } from '@escolinha/shared';
import { todayInBrazil } from '@/lib/format-day';
import { maskCep, maskCpf, maskPhone } from '@/lib/masks';
import { BRAZILIAN_STATES } from '@/lib/states';
import type { EditableFields } from './editable-fields';

/** What the form holds: every field as text (the checkbox as a boolean), masked as shown. */
export interface FormValues {
  fullName: string;
  cpf: string;
  rg: string;
  birthDate: string;
  sex: string;
  phone: string;
  contactEmail: string;
  addressZip: string;
  addressStreet: string;
  addressNumber: string;
  addressComplement: string;
  addressDistrict: string;
  addressCity: string;
  addressState: string;
  schoolName: string;
  schoolGrade: string;
  shirtSize: string;
  shortsSize: string;
  shoeSize: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  imageConsent: boolean;
}

export type FieldName = keyof FormValues;
export type Errors = Partial<Record<FieldName, string>>;
export type UpdateBody = NonNullable<PatchApiAthletesByIdData['body']>;

export function toFormValues(profile: AthleteProfile): FormValues {
  return {
    fullName: profile.fullName,
    cpf: maskCpf(profile.cpf ?? ''),
    rg: profile.rg ?? '',
    birthDate: profile.birthDate ?? '',
    sex: profile.sex ?? '',
    phone: maskPhone(profile.phone ?? ''),
    contactEmail: profile.contactEmail ?? '',
    addressZip: maskCep(profile.addressZip ?? ''),
    addressStreet: profile.addressStreet ?? '',
    addressNumber: profile.addressNumber ?? '',
    addressComplement: profile.addressComplement ?? '',
    addressDistrict: profile.addressDistrict ?? '',
    addressCity: profile.addressCity ?? '',
    addressState: profile.addressState ?? '',
    schoolName: profile.schoolName ?? '',
    schoolGrade: profile.schoolGrade ?? '',
    shirtSize: profile.shirtSize ?? '',
    shortsSize: profile.shortsSize ?? '',
    shoeSize: profile.shoeSize === null ? '' : String(profile.shoeSize),
    emergencyContactName: profile.emergencyContactName ?? '',
    emergencyContactPhone: maskPhone(profile.emergencyContactPhone ?? ''),
    imageConsent: profile.imageConsent,
  };
}

const digits = (value: string) => value.replace(/\D/g, '');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A field's rule: the value the API takes, or the pt-BR message. */
type Rule = (raw: string) => { value: unknown } | { error: string };

const ok = (value: unknown) => ({ value });
const fail = (error: string) => ({ error });

const text =
  (max: number, mandatory: boolean): Rule =>
  (raw) => {
    const value = raw.trim();
    if (mandatory && value === '') return fail('Preencha este campo.');
    return value.length > max ? fail('Texto longo demais.') : ok(value);
  };

const phone: Rule = (raw) => {
  const value = digits(raw);
  return value.length === 10 || value.length === 11
    ? ok(value)
    : fail('Informe um telefone com DDD.');
};

/** One rule per text field; the output is what the API takes. */
const rules: Record<Exclude<FieldName, 'imageConsent'>, Rule> = {
  fullName: text(120, true),
  cpf: (raw) => {
    const value = digits(raw);
    return isValidCpf(value) ? ok(value) : fail('Informe um CPF válido.');
  },
  rg: text(20, false),
  birthDate: (raw) => {
    if (!DAY.test(raw)) return fail('Informe a data de nascimento.');
    if (raw < '1900-01-01') return fail('Informe uma data válida.');
    return raw > todayInBrazil() ? fail('A data não pode ser futura.') : ok(raw);
  },
  sex: (raw) => ((SEXES as readonly string[]).includes(raw) ? ok(raw) : fail('Escolha uma opção.')),
  phone,
  contactEmail: (raw) => {
    const value = raw.trim().toLowerCase();
    if (value === '') return ok(null);
    return EMAIL.test(value) && value.length <= 254 ? ok(value) : fail('Informe um e-mail válido.');
  },
  addressZip: (raw) => {
    const value = digits(raw);
    return value.length === 8 ? ok(value) : fail('Informe um CEP com 8 números.');
  },
  addressStreet: text(120, true),
  addressNumber: text(20, true),
  addressComplement: text(60, false),
  addressDistrict: text(80, true),
  addressCity: text(80, true),
  addressState: (raw) =>
    BRAZILIAN_STATES.some(([uf]) => uf === raw) ? ok(raw) : fail('Escolha um estado.'),
  schoolName: text(120, false),
  schoolGrade: text(40, false),
  shirtSize: text(10, false),
  shortsSize: text(10, false),
  shoeSize: (raw) => {
    const value = raw.trim();
    if (value === '') return ok(null);
    const size = Number(value);
    return Number.isInteger(size) && size >= 15 && size <= 60
      ? ok(size)
      : fail('Informe um número entre 15 e 60.');
  },
  emergencyContactName: text(120, true),
  emergencyContactPhone: phone,
};

/** The fields only some people may send; the rest follow `personalData`. */
function mayEdit(field: FieldName, allowed: EditableFields, value: unknown): boolean {
  if (!allowed.personalData) return false;
  if (field === 'cpf' || field === 'birthDate') return allowed.lockedIdentity;
  if (field === 'contactEmail') return allowed.contactEmail;
  // Withdrawing the consent only needs `update`; granting it may not be allowed (M4-D23).
  if (field === 'imageConsent') return allowed.grantImageConsent || value === false;
  return true;
}

export type Dirty = Partial<Record<FieldName, boolean>>;

/**
 * The `PATCH` body: only the fields the person changed and may send. A locked field is left out
 * even when it is dirty, and the stored value is never sent. Fields that fail their rule come back
 * as `errors`, in pt-BR.
 */
export function buildUpdate(
  values: FormValues,
  dirty: Dirty,
  allowed: EditableFields,
): { body: UpdateBody; errors: Errors } {
  const body: Record<string, unknown> = {};
  const errors: Errors = {};
  for (const field of Object.keys(values) as FieldName[]) {
    if (dirty[field] !== true || !mayEdit(field, allowed, values[field])) continue;
    if (field === 'imageConsent') {
      body.imageConsent = values.imageConsent;
      continue;
    }
    const result = rules[field](String(values[field]));
    if ('error' in result) errors[field] = result.error;
    else body[field] = result.value;
  }
  return { body: body, errors };
}
