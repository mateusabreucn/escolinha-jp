import type { UserSummary } from '@escolinha/api-client';

export type StoredRole = UserSummary['roles'][number];
export type UserStatus = UserSummary['status'];

/** Display order of the stored roles everywhere in the panel. */
export const STORED_ROLES: readonly StoredRole[] = ['admin', 'management', 'coach'];

export const roleLabels: Record<StoredRole, string> = {
  admin: 'Administrador(a)',
  management: 'Gestão',
  coach: 'Treinador(a)',
};

export const statusLabels: Record<UserStatus, string> = {
  invited: 'Convidado',
  active: 'Ativo',
  inactive: 'Inativo',
};

export const USER_STATUSES: readonly UserStatus[] = ['invited', 'active', 'inactive'];

/** API codes of the users API whose pt-BR `message` is shown as it comes. */
export const USER_ERROR_CODES = [
  'cannot_deactivate_self',
  'cannot_remove_own_admin',
  'last_admin',
  'email_taken',
  'email_not_editable',
  'not_invited',
  'not_found',
  'validation_failed',
  'forbidden',
];

export const GENERIC_USER_ERROR = 'Não foi possível concluir a ação. Tente novamente.';
