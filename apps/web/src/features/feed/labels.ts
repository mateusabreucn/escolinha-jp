export type FeedPeriod = 'today' | 'this_week' | 'this_month' | 'older';

export const MURAL_TITLE = 'Mural';
export const LIST_ERROR = 'Não foi possível carregar o mural.';
export const EMPTY_STATE = 'Nenhum aviso por enquanto.';
export const EMPTY_FILTERED_STATE = 'Nenhuma publicação encontrada com este filtro.';
export const END_OF_LIST = 'Você já viu tudo';
export const PINNED_HEADING = 'Fixados';
export const NEW_POST_LABEL = 'Novo post';
export const IMPORTANT_LABEL = 'Importante';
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
