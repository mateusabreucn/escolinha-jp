import { FEED_ERROR_CODES, feedErrorLabels, type FeedErrorCode } from '@escolinha/shared';
import { readApiError } from '@/features/auth/api-error';

export type FeedPeriod = 'today' | 'this_week' | 'this_month' | 'older';

export const MURAL_TITLE = 'Mural';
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
export const EMPTY_FILTERED_STATE = 'Nenhuma publicação encontrada com este filtro.';
export const END_OF_LIST = 'Você já viu tudo';
export const PINNED_HEADING = 'Fixados';
export const NEW_POST_LABEL = 'Novo post';
export const IMPORTANT_LABEL = 'Importante';
export const PIN_TOP_LABEL = 'Fixar no topo';
export const COMMENTS_OPEN_LABEL = 'Comentários abertos';
export const NEW_BADGE_LABEL = 'Novo';
export const OPEN_POLL_LABEL = 'Enquete aberta';
export const ALL_TYPES_LABEL = 'Todos';
export const LOAD_MORE_LABEL = 'Carregar mais';
export const LOADING_MORE_LABEL = 'Carregando…';
export const EDITED_LABEL = 'editado';
export const DEFAULT_IMAGE_ALT = 'Imagem do post';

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

/** Authenticated stream URL for a post image (M8-D6). */
export function postImageUrl(postId: string, fileId: string): string {
  return `/api/posts/${encodeURIComponent(postId)}/images/${encodeURIComponent(fileId)}`;
}
