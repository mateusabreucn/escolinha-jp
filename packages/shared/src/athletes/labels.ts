/** Enum values mirror `docs/database/schema.dbml`. Labels are the only Portuguese here. */

export const SEXES = ['female', 'male'] as const;
export type Sex = (typeof SEXES)[number];

export const ATHLETE_STATUSES = ['active', 'on_leave', 'inactive'] as const;
export type AthleteStatus = (typeof ATHLETE_STATUSES)[number];

export const GUARDIAN_RELATIONSHIPS = [
  'mother',
  'father',
  'grandparent',
  'uncle_aunt',
  'sibling',
  'legal_guardian',
  'other',
] as const;
export type GuardianRelationship = (typeof GUARDIAN_RELATIONSHIPS)[number];

export const ENROLLMENT_STATUSES = ['pending', 'in_review', 'approved', 'rejected'] as const;
export type EnrollmentStatus = (typeof ENROLLMENT_STATUSES)[number];

export const DOCUMENT_REQUIREMENTS = ['enrollment', 'competition', 'optional'] as const;
export type DocumentRequirement = (typeof DOCUMENT_REQUIREMENTS)[number];

export const DOCUMENT_STATUSES = ['pending', 'approved', 'resubmit_requested'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export const sexLabels: Record<Sex, string> = {
  female: 'Feminino',
  male: 'Masculino',
};

export const athleteStatusLabels: Record<AthleteStatus, string> = {
  active: 'Ativo',
  on_leave: 'Afastado',
  inactive: 'Inativo',
};

export const guardianRelationshipLabels: Record<GuardianRelationship, string> = {
  mother: 'Mãe',
  father: 'Pai',
  grandparent: 'Avô ou avó',
  uncle_aunt: 'Tio ou tia',
  sibling: 'Irmão ou irmã',
  legal_guardian: 'Responsável legal',
  other: 'Outro',
};

export const enrollmentStatusLabels: Record<EnrollmentStatus, string> = {
  pending: 'Pendente',
  in_review: 'Em análise',
  approved: 'Aprovada',
  rejected: 'Recusada',
};

export const documentRequirementLabels: Record<DocumentRequirement, string> = {
  enrollment: 'Na inscrição',
  competition: 'Para competições',
  optional: 'Opcional',
};

export const documentStatusLabels: Record<DocumentStatus, string> = {
  pending: 'Aguardando análise',
  approved: 'Aprovado',
  resubmit_requested: 'Reenvio solicitado',
};
