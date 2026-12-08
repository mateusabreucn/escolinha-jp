import type { RecordMark } from '@escolinha/api-client';
import { messageForError } from '@/features/auth/api-error';

export const MARKS_TAB_LABEL = 'Marcas';
export const SAVE_ERROR = 'Não foi possível salvar a marca. Tente novamente.';
export const ACTION_ERROR = 'Não foi possível concluir a ação. Tente novamente.';

/** API codes whose pt-BR `message` is shown as it comes. */
const API_CODES = [
  'invalid_mark',
  'invalid_wind',
  'date_in_future',
  'competition_name_required',
  'discipline_not_found',
  'discipline_inactive',
  'athlete_not_found',
  'personal_mark_not_found',
  'mark_staff_entered',
  'training_mark_not_found',
  'training_mark_changed',
  'training_mark_review_not_found',
  'forbidden',
  'rate_limited',
];

export const markErrorMessage = (error: unknown, fallback: string): string =>
  messageForError(error, API_CODES, fallback);

/** Where a mark came from (M7-D23). */
export function sourceLabel(mark: Pick<RecordMark, 'source' | 'title' | 'enteredAs'>): string {
  if (mark.source === 'competition_result') return `Competição: ${mark.title ?? ''}`;
  if (mark.source === 'training') return `Treino: ${mark.title ?? ''}`;
  const author = mark.enteredAs === 'family' ? 'Informada pelo atleta' : 'Lançada pela equipe';
  return mark.title ? `Competição: ${mark.title} · ${author}` : author;
}
