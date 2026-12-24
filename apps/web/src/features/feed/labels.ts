import { FEED_ERROR_CODES, feedErrorLabels, type FeedErrorCode } from '@escolinha/shared';
import { readApiError } from '@/features/auth/api-error';

export type FeedPeriod = 'today' | 'this_week' | 'this_month' | 'older';

export const MURAL_TITLE = 'Mural';
export const HIGHLIGHTS_TITLE = 'Avisos em destaque';
export const HIGHLIGHTS_LOAD_ERROR = 'Não foi possível carregar os avisos em destaque.';
export const VIEW_ALL_MURAL_LABEL = 'Ver todo o mural';
export const NEW_POST_TITLE = 'Nova publicação';
export const EDIT_POST_TITLE = 'Editar publicação';
export const NO_ACCESS = 'Você não tem permissão para ver isto.';
export const POST_NOT_FOUND = 'Publicação não encontrada.';
export const LIST_ERROR = 'Não foi possível carregar o mural.';
export const POST_LOAD_ERROR = 'Não foi possível carregar a publicação.';
export const TARGETS_LOAD_ERROR = 'Não foi possível carregar os destinos.';
export const POST_SAVE_ERROR = 'Não foi possível salvar a publicação. Tente novamente.';
export const IMAGE_UPLOAD_ERROR = 'Não foi possível enviar a imagem. Tente novamente.';
export const IMAGE_REMOVE_ERROR = 'Não foi possível remover a imagem. Tente novamente.';
export const IMAGE_TYPE_ERROR = 'Envie imagens nos formatos JPEG, PNG ou WebP.';
export const IMAGE_SIZE_ERROR = 'A imagem passa de 5 MB. Escolha um arquivo menor.';
export const MARKDOWN_HELP = 'Use **negrito**, *itálico*, listas com - e links com https://';
export const PREVIEW_EMPTY_HINT = 'A pré-visualização aparece aqui enquanto você escreve.';
export const EMPTY_STATE = 'Nenhum aviso por enquanto.';
export const END_OF_LIST = 'Você já viu tudo';
export const PINNED_HEADING = 'Fixados';
export const NEW_POST_LABEL = 'Novo post';
export const IMPORTANT_LABEL = 'Importante';
export const PIN_TOP_LABEL = 'Fixar no topo';
export const COMMENTS_OPEN_LABEL = 'Comentários abertos';
export const PUBLIC_SWITCH_LABEL = 'Publicar no site';
export const PUBLIC_NOTICE = 'Este post ficará visível para qualquer pessoa na internet';
export const PUBLIC_DISABLED_POLL_REASON = 'Enquetes não podem ser publicadas no site.';
export const PUBLIC_DISABLED_TARGET_REASON =
  'Selecione apenas "Todos" como destino para publicar no site.';
export const POLL_SECTION_TITLE = 'Opções da enquete';
export const POLL_MULTIPLE_LABEL = 'Permitir mais de uma resposta';
export const POLL_CLOSES_AT_LABEL = 'Encerrar em';
export const POLL_CLOSES_DATE_LABEL = 'Data de encerramento';
export const POLL_CLOSES_TIME_LABEL = 'Hora de encerramento';
export const POLL_CLEAR_CLOSE_LABEL = 'Limpar encerramento';
export const POLL_ADD_OPTION_LABEL = 'Adicionar opção';
export const POLL_MAX_OPTIONS_HINT = 'A enquete pode ter no máximo 10 opções.';
export const POLL_OPTIONS_LOCKED_NOTICE =
  'Esta enquete já recebeu votos. As opções e a escolha múltipla não podem mais ser alteradas, mas você ainda pode alterar a data de encerramento.';
export const POLL_BODY_OPTIONAL_HINT = 'Opcional para enquetes.';
export const NEW_BADGE_LABEL = 'Novo';
export const OPEN_POLL_LABEL = 'Enquete aberta';
export const ALL_TYPES_LABEL = 'Todos';
export const LOAD_MORE_LABEL = 'Carregar mais';
export const LOADING_MORE_LABEL = 'Carregando…';
export const EDITED_LABEL = 'editado';
export const DEFAULT_IMAGE_ALT = 'Imagem do post';
export const PINNED_BADGE_LABEL = 'Fixado';
export const PUBLIC_BADGE_LABEL = 'Público';
export const PIN_ACTION_LABEL = 'Fixar';
export const UNPIN_ACTION_LABEL = 'Desafixar';
export const CLOSE_COMMENTS_LABEL = 'Fechar comentários';
export const OPEN_COMMENTS_LABEL = 'Abrir comentários';
export const DELETE_POST_LABEL = 'Excluir post';
export const COMMENTS_TITLE = 'Comentários';
export const COMMENTS_CLOSED_LABEL = 'Comentários fechados';
export const COMMENT_DELETED_LABEL = 'Comentário removido';
export const COMMENTS_EMPTY_LABEL = 'Nenhum comentário ainda.';
export const COMMENTS_LOAD_ERROR = 'Não foi possível carregar os comentários.';
export const COMMENT_SEND_ERROR = 'Não foi possível enviar o comentário. Tente novamente.';
export const COMMENT_SAVE_ERROR = 'Não foi possível salvar o comentário. Tente novamente.';
export const COMMENT_DELETE_ERROR = 'Não foi possível excluir o comentário. Tente novamente.';
export const LIKE_ERROR = 'Não foi possível atualizar a curtida. Tente novamente.';
export const POST_ACTION_ERROR = 'Não foi possível concluir a ação. Tente novamente.';
export const POST_DELETE_ERROR = 'Não foi possível excluir a publicação. Tente novamente.';
export const POLL_TITLE = 'Enquete';
export const POLL_VOTE_LABEL = 'Votar';
export const POLL_CHANGE_VOTE_LABEL = 'Alterar voto';
export const POLL_WITHDRAW_VOTE_LABEL = 'Retirar voto';
export const POLL_CLOSE_LABEL = 'Encerrar enquete';
export const POLL_VOTE_ERROR = 'Não foi possível registrar seu voto. Tente novamente.';
export const POLL_WITHDRAW_ERROR = 'Não foi possível retirar seu voto. Tente novamente.';
export const POLL_CLOSE_ERROR = 'Não foi possível encerrar a enquete. Tente novamente.';

export const periodLabels: Record<FeedPeriod, string> = {
  today: 'Hoje',
  this_week: 'Esta semana',
  this_month: 'Este mês',
  older: 'Mais antigos',
};

const FEED_ERROR_CODE_SET = new Set<string>(FEED_ERROR_CODES);
const EXTRA_ALLOWED_CODES = new Set<string>([
  'invalid_file',
  'file_too_large',
  'file_type_not_allowed',
  'forbidden',
  'post_not_found',
  'not_found',
  'rate_limited',
  'validation_failed',
]);

/** Maps an API error from feed routes to a pt-BR message, never exposing raw internal errors. */
export function feedErrorMessage(error: unknown, fallback: string): string {
  const apiError = readApiError(error);
  if (!apiError) return fallback;
  if (FEED_ERROR_CODE_SET.has(apiError.code)) {
    return apiError.message || feedErrorLabels[apiError.code as FeedErrorCode];
  }
  if (EXTRA_ALLOWED_CODES.has(apiError.code)) {
    return apiError.message || fallback;
  }
  return fallback;
}

/** `1 publicação nova`, `3 publicações novas` — screen-reader label for the Mural badge. */
export function unreadPostsLabel(count: number): string {
  return count === 1 ? '1 publicação nova' : `${count} publicações novas`;
}

/** `1 curtida`, `3 curtidas`. */
export function likesLabel(count: number): string {
  return count === 1 ? '1 curtida' : `${count} curtidas`;
}

/** `1 comentário`, `3 comentários`. */
export function commentsLabel(count: number): string {
  return count === 1 ? '1 comentário' : `${count} comentários`;
}

/** `1 voto`, `3 votos`. */
export function votesLabel(count: number): string {
  return count === 1 ? '1 voto' : `${count} votos`;
}

/** `1 participante`, `3 participantes`. */
export function votersLabel(count: number): string {
  return count === 1 ? '1 participante' : `${count} participantes`;
}

/** Authenticated stream URL for a post image (M8-D6). */
export function postImageUrl(postId: string, fileId: string): string {
  return `/api/posts/${encodeURIComponent(postId)}/images/${encodeURIComponent(fileId)}`;
}

export const BACK_TO_MURAL = { to: '/mural', label: 'Voltar ao mural' };
/** The title of a post's page while the post itself is not on screen. */
export const POST_PAGE_TITLE = 'Publicação';
