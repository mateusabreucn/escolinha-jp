import type { EnrollmentFormInput } from '@escolinha/shared';
import type { DefaultValues } from 'react-hook-form';

/**
 * What the form holds while it is filled: the shared schema's input, exactly. The same shape
 * serves the public form and, later, the panel's edit screen.
 */
export type FormValues = EnrollmentFormInput;

export type FormGuardian = NonNullable<EnrollmentFormInput['guardians']>[number];

export const defaultValues: DefaultValues<FormValues> = {
  athlete: { fullName: '', cpf: '', rg: '', birthDate: '', phone: '', email: '' },
  address: { zip: '', street: '', number: '', complement: '', district: '', city: '', state: '' },
  school: { name: '', grade: '' },
  health: { allergies: '', medicalNotes: '' },
  emergencyContact: { name: '', phone: '' },
  sizes: { shirt: '', shorts: '' },
  modalityIds: [],
  imageConsent: false,
  guardians: [],
  socioeconomic: { familyIncomeRange: '', schoolType: '' },
};

/** A guardian card with nothing typed; the relationship is chosen by the family, never preset. */
export function blankGuardian(): FormGuardian {
  return {
    fullName: '',
    cpf: '',
    // Left unset on purpose: the select shows "Escolha" until the family picks one.
    relationship: undefined as unknown as FormGuardian['relationship'],
    phone: '',
    email: '',
  };
}

/** Top-level form fields, which is what `trigger` validates one step at a time. */
export type StepField = keyof EnrollmentFormInput;

export interface Step {
  id: StepId;
  title: string;
  /** The schema fields this step owns. Documents and review own none. */
  fields: readonly StepField[];
}

export type StepId =
  | 'athlete'
  | 'address'
  | 'school'
  | 'health'
  | 'guardians'
  | 'modalities'
  | 'socioeconomic'
  | 'consents'
  | 'documents'
  | 'review';

/** M4 spec §4.1, one screen each at 360 px. */
export const STEPS: readonly Step[] = [
  { id: 'athlete', title: 'Atleta', fields: ['athlete'] },
  { id: 'address', title: 'Endereço', fields: ['address'] },
  { id: 'school', title: 'Escola', fields: ['school'] },
  { id: 'health', title: 'Saúde', fields: ['health', 'emergencyContact'] },
  { id: 'guardians', title: 'Responsáveis', fields: ['guardians'] },
  { id: 'modalities', title: 'Modalidades e tamanhos', fields: ['modalityIds', 'sizes'] },
  { id: 'socioeconomic', title: 'Socioeconômico', fields: ['socioeconomic'] },
  { id: 'consents', title: 'Consentimentos', fields: ['imageConsent', 'dataConsent'] },
  { id: 'documents', title: 'Documentos', fields: [] },
  { id: 'review', title: 'Revisão', fields: [] },
];
