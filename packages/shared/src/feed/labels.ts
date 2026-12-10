/** Enum values mirror spec M8 §6 S1 (and the schema). Labels are the only Portuguese here. */

export const POST_TYPES = ['notice', 'news', 'achievement', 'poll'] as const;
export type PostType = (typeof POST_TYPES)[number];

export const POST_TARGET_KINDS = ['everyone', 'role', 'group', 'athlete'] as const;
export type PostTargetKind = (typeof POST_TARGET_KINDS)[number];

export const POST_TARGET_ROLES = ['coach', 'athlete', 'guardian'] as const;
export type PostTargetRole = (typeof POST_TARGET_ROLES)[number];

export const FEED_ERROR_CODES = [
  'target_not_allowed',
  'pin_not_allowed',
  'public_not_allowed',
  'too_many_pinned',
  'public_requires_everyone',
  'public_poll_not_allowed',
  'invalid_poll_options',
  'poll_closes_in_past',
  'poll_options_locked',
  'poll_closed',
  'vote_not_allowed',
  'invalid_vote',
  'comments_closed',
  'comment_not_author',
  'comment_deleted',
  'too_many_images',
  'body_required',
] as const;
export type FeedErrorCode = (typeof FEED_ERROR_CODES)[number];

export const postTypeLabels: Record<PostType, string> = {
  notice: 'Aviso',
  news: 'Notícia',
  achievement: 'Conquista',
  poll: 'Enquete',
};

export const postTargetKindLabels: Record<PostTargetKind, string> = {
  everyone: 'Todos',
  role: 'Papel',
  group: 'Grupo',
  athlete: 'Atleta',
};

export const postTargetRoleLabels: Record<PostTargetRole, string> = {
  coach: 'Treinadores',
  athlete: 'Atletas',
  guardian: 'Responsáveis',
};

export const feedErrorLabels: Record<FeedErrorCode, string> = {
  target_not_allowed: 'Você só pode publicar para seus grupos e atletas.',
  pin_not_allowed: 'Apenas a gestão pode fixar publicações.',
  public_not_allowed: 'Apenas a gestão pode publicar no site.',
  too_many_pinned: 'Já existem 3 publicações fixadas. Desafixe uma antes de fixar outra.',
  public_requires_everyone: 'Publicações no site devem ser direcionadas para todos.',
  public_poll_not_allowed: 'Enquetes não podem ser publicadas no site.',
  invalid_poll_options: 'A enquete precisa ter entre 2 e 10 opções.',
  poll_closes_in_past: 'A data de encerramento da enquete deve estar no futuro.',
  poll_options_locked: 'As opções da enquete não podem ser alteradas após o primeiro voto.',
  poll_closed: 'Esta enquete já foi encerrada.',
  vote_not_allowed: 'Seu perfil não pode votar em enquetes.',
  invalid_vote: 'Selecione uma opção válida para votar.',
  comments_closed: 'Os comentários desta publicação estão fechados.',
  comment_not_author: 'Você só pode editar seus próprios comentários.',
  comment_deleted: 'Este comentário já foi removido.',
  too_many_images: 'Uma publicação pode ter no máximo 6 imagens.',
  body_required: 'Escreva o texto da publicação.',
};

const GENERIC_FEED_ERROR = 'Não foi possível concluir a ação. Tente novamente.';

/** The pt-BR message for a feed error code, or a plain fallback when unknown. */
export function feedErrorLabel(code: string): string {
  return (feedErrorLabels as Record<string, string>)[code] ?? GENERIC_FEED_ERROR;
}
