import type { AddGroupMembersResult } from '@escolinha/api-client';
import { readApiError } from '@/features/auth/api-error';

/**
 * The glossary lists "Turma" for group (provisional); the issue asks for "Grupos". The menu entry
 * and the page title read from here, so the client's final word changes in one place.
 */
export const GROUPS_NAV_LABEL = 'Grupos';

export const NO_ACCESS = 'Você não tem permissão para ver esta página.';
export const GENERIC_GROUP_ERROR = 'Não foi possível concluir a ação. Tente novamente.';

export const LEAD_REQUIRED_MESSAGE = 'Escolha ao menos um(a) treinador(a) responsável ativo(a).';

/** pt-BR text of the API codes the groups screens can meet. Anything else gets the generic text. */
const groupErrorMessages: Record<string, string> = {
  forbidden: 'Você não tem permissão para fazer isto.',
  group_not_found: 'Grupo não encontrado.',
  group_inactive: 'Este grupo está desativado. Reative o grupo para fazer alterações.',
  group_active: 'Este grupo já está ativo.',
  validation_failed: 'Confira os campos e tente novamente.',
  invalid_level: 'Escolha um nível técnico ativo da lista.',
  invalid_category: 'Escolha uma categoria ativa da lista.',
  invalid_modality: 'Escolha modalidades ativas da lista.',
  invalid_coach:
    'Escolha apenas treinadores(as) ativos(as). Alguém da lista não existe ou está inativo(a).',
  lead_required: LEAD_REQUIRED_MESSAGE,
  joined_in_future: 'A data de entrada não pode estar no futuro.',
  invalid_left_date: 'A data de saída não pode ser antes da entrada do atleta no grupo.',
  member_not_found: 'Este atleta não está mais no grupo. Atualize a lista.',
};

/** The pt-BR message for a failed groups call; the API's own text is never shown as it comes. */
export function groupErrorMessage(error: unknown): string {
  const code = readApiError(error)?.code;
  return (code && groupErrorMessages[code]) || GENERIC_GROUP_ERROR;
}

export type AddMemberOutcome = AddGroupMembersResult['results'][number]['result'];

/** What happened to one athlete of an "add members" request, as the dialog shows it. */
export const memberOutcomeLabels: Record<AddMemberOutcome, string> = {
  added: 'Adicionado ao grupo',
  already_member: 'Já está no grupo',
  athlete_inactive: 'Atleta inativo: não pode entrar no grupo',
  athlete_not_found: 'Atleta não encontrado',
  overlaps_history: 'Já esteve no grupo nesse período: confira o histórico',
};

/** `Ana Lima: adicionado ao grupo.` */
export function memberOutcomeSentence(name: string, outcome: AddMemberOutcome): string {
  const label = memberOutcomeLabels[outcome];
  return `${name}: ${label.charAt(0).toLowerCase()}${label.slice(1)}.`;
}

export function athleteCount(count: number): string {
  return count === 1 ? '1 atleta' : `${count} atletas`;
}

export type GroupSituation = 'true' | 'false' | 'all';

export const GROUP_SITUATIONS: readonly { value: GroupSituation; label: string }[] = [
  { value: 'true', label: 'Ativos' },
  { value: 'false', label: 'Desativados' },
  { value: 'all', label: 'Todos' },
];
