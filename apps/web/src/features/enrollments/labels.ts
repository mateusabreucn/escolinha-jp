import type { ApprovalPreview, EnrollmentSummary } from '@escolinha/api-client';
import { sexLabels } from '@escolinha/shared';
import { maskCep, maskPhone } from '@/lib/masks';

export type EnrollmentStatus = EnrollmentSummary['status'];
export type LoginOutcome = ApprovalPreview['athlete']['login']['outcome'];
export type BlockingCode = ApprovalPreview['blockingProblems'][number]['code'];

/** The queue's tabs, in the order management works through them. */
export const ENROLLMENT_STATUSES: readonly EnrollmentStatus[] = [
  'pending',
  'in_review',
  'approved',
  'rejected',
];

export const statusLabels: Record<EnrollmentStatus, string> = {
  pending: 'Pendente',
  in_review: 'Em análise',
  approved: 'Aprovada',
  rejected: 'Recusada',
};

export const tabLabels: Record<EnrollmentStatus, string> = {
  pending: 'Pendentes',
  in_review: 'Em análise',
  approved: 'Aprovadas',
  rejected: 'Recusadas',
};

export const emptyLabels: Record<EnrollmentStatus, string> = {
  pending: 'Nenhuma inscrição pendente.',
  in_review: 'Nenhuma inscrição em análise.',
  approved: 'Nenhuma inscrição aprovada.',
  rejected: 'Nenhuma inscrição recusada.',
};

/**
 * What the preview says next to a person about the login. Only `email_unverified` (M4-D22) and
 * `no_email` explain why nobody is invited; neither is an error and neither blocks the approval.
 */
export function loginOutcomeText(
  outcome: LoginOutcome,
  email: string | null,
  subject: 'athlete' | 'guardian' = 'guardian',
): string {
  switch (outcome) {
    case 'will_invite':
      return `Enviaremos um convite para ${email ?? 'o e-mail informado'}.`;
    case 'has_login':
      return 'Já tem acesso ao sistema: não precisa de novo convite.';
    case 'no_email':
      return 'Sem e-mail informado: não enviaremos convite. Convide depois, quando houver um e-mail.';
    case 'email_unverified':
      // The guardian invite route cannot reach the athlete's own person (M4-D24).
      if (subject === 'athlete') {
        return 'E-mail diferente do cadastro: não enviaremos convite. Depois da aprovação, use "Enviar convite" no perfil do atleta.';
      }
      return 'E-mail diferente do cadastro: não enviaremos convite. Convide depois, na aba Responsáveis.';
    case 'email_conflict':
      return 'Outra pessoa já usa este e-mail para entrar.';
  }
}

/** What to do about each blocking problem. The API's own message says what is wrong. */
export const blockingTodo: Record<BlockingCode, string> = {
  already_athlete:
    'Confira se a inscrição é repetida e recuse-a, ou corrija o CPF em Editar (feche esta janela primeiro).',
  minor_without_guardian: 'Feche esta janela, toque em Editar e informe um responsável.',
  email_conflict: 'Feche esta janela, toque em Editar e corrija o e-mail.',
};

/** Fields the preview compares between the form and the stored person. */
const differenceLabels: Record<string, string> = {
  fullName: 'Nome',
  rg: 'RG',
  birthDate: 'Data de nascimento',
  sex: 'Sexo',
  phone: 'Telefone',
  contactEmail: 'E-mail',
  addressZip: 'CEP',
  addressStreet: 'Rua',
  addressNumber: 'Número',
  addressComplement: 'Complemento',
  addressDistrict: 'Bairro',
  addressCity: 'Cidade',
  addressState: 'Estado',
};

export const NOT_GIVEN = 'Não informado';

export function differenceLabel(field: string): string {
  return differenceLabels[field] ?? 'Outro dado';
}

/** `2000-05-10` as `10/05/2000`, by splitting the text so no time zone moves the day. */
export function formatIsoDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso;
}

/** A stored or typed value of a compared field, the way a person reads it. */
export function differenceValue(field: string, value: string | null): string {
  if (value === null || value.trim() === '') return NOT_GIVEN;
  switch (field) {
    case 'birthDate':
      return formatIsoDate(value);
    case 'phone':
      return maskPhone(value);
    case 'addressZip':
      return maskCep(value);
    case 'sex':
      return value === 'female' || value === 'male' ? sexLabels[value] : value;
    default:
      return value;
  }
}

const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** `dd/MM/yyyy` in Brasília time. */
export function formatSubmittedDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}

/** API codes whose pt-BR `message` is shown as it comes. */
export const ENROLLMENT_ERROR_CODES = [
  'invalid_status',
  'already_athlete',
  'email_conflict',
  'minor_without_guardian',
  'approval_conflict',
  'validation_failed',
  'not_found',
  'forbidden',
];

export const GENERIC_ENROLLMENT_ERROR = 'Não foi possível concluir a ação. Tente novamente.';

const KB = 1024;
const MB = KB * KB;

/** `250000` as `244 KB`; a file is never shown in bytes. */
export function formatFileSize(bytes: number): string {
  const format = (value: number, unit: string) =>
    `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(value)} ${unit}`;
  return bytes >= MB ? format(bytes / MB, 'MB') : format(Math.max(1, Math.round(bytes / KB)), 'KB');
}
