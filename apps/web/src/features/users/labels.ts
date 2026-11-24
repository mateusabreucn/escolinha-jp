import type { UserSummary } from '@escolinha/api-client';
import type { StoredRole } from '@escolinha/shared';

export type UserStatus = UserSummary['status'];

/** pt-BR label of every stored role; a new role in `@escolinha/shared` fails to compile until labelled. */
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
