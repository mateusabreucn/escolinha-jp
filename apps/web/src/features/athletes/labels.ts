import { auditActionLabel, AUDIT_ACTIONS } from '@escolinha/shared';

export const NO_ACCESS = 'Você não tem permissão para ver esta página.';
export const NOT_FOUND = 'Atleta não encontrado';
export const NOT_GIVEN = 'Não informado';
export const GENERIC_ATHLETE_ERROR = 'Não foi possível concluir a ação. Tente novamente.';

/** API codes whose pt-BR `message` is shown as it comes. */
export const ATHLETE_ERROR_CODES = [
  'forbidden',
  'not_found',
  'locked_field',
  'cpf_in_use',
  'modality_already_active',
  'modality_not_active',
  'validation_failed',
  // Photo
  'file_too_large',
  'file_type_not_allowed',
  'invalid_photo',
  'rate_limited',
  // Guardians and invites
  'self_guardian',
  'guardian_not_found',
  'already_linked',
  'last_guardian',
  'has_login',
  'no_contact_email',
  'email_conflict',
  'link_conflict',
  'athlete_minor',
  // CBAt data
  'cbat_number_taken',
  'invalid_sus_card',
];

/** Shown for an action this version of the panel has no pt-BR label for. Never the raw code. */
const UNKNOWN_ACTION = 'Alteração registrada';

/** The pt-BR label of an audit action, or a neutral sentence; a raw code never reaches the screen. */
export function historyActionLabel(action: string): string {
  return AUDIT_ACTIONS.includes(action) ? auditActionLabel(action) : UNKNOWN_ACTION;
}

/** pt-BR names for the fields the history lists; any other field is not shown by name. */
export const FIELD_LABELS: Record<string, string> = {
  fullName: 'Nome',
  cpf: 'CPF',
  rg: 'RG',
  birthDate: 'Data de nascimento',
  contactEmail: 'E-mail de contato',
  sex: 'Sexo',
  phone: 'Telefone',
  addressZip: 'CEP',
  addressStreet: 'Rua',
  addressNumber: 'Número',
  addressComplement: 'Complemento',
  addressDistrict: 'Bairro',
  addressCity: 'Cidade',
  addressState: 'Estado',
  schoolName: 'Escola',
  schoolGrade: 'Série',
  shirtSize: 'Camiseta',
  shortsSize: 'Bermuda',
  shoeSize: 'Calçado',
  emergencyContactName: 'Contato de emergência',
  emergencyContactPhone: 'Telefone de emergência',
  imageConsent: 'Uso de imagem',
  cbatNumber: 'Nº de registro CBAt',
  cbatInscriptionValidUntil: 'Inscrição CBAt válida até',
  susCardNumber: 'Cartão SUS',
  status: 'Situação',
  technicalLevelId: 'Nível técnico',
  modalityId: 'Modalidade',
  relationship: 'Parentesco',
  isPrimary: 'Responsável principal',
};
