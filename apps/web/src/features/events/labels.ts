import { messageForError } from '@/features/auth/api-error';

export const EVENTS_TITLE = 'Eventos';
export const NO_ACCESS = 'Você não tem permissão para ver isto.';
export const NOT_FOUND = 'Evento não encontrado.';
export const LIST_ERROR = 'Não foi possível carregar os eventos.';
export const LOAD_ERROR = 'Não foi possível carregar o evento.';
export const SAVE_ERROR = 'Não foi possível salvar o evento. Tente novamente.';
export const ACTION_ERROR = 'Não foi possível concluir a ação. Tente novamente.';
export const CANCELLED = 'Cancelado';
export const CANCELLED_NOT_EDITABLE = 'Este evento foi cancelado e não pode ser editado.';
export const TEMPLATE_FAILED =
  'O evento foi salvo, mas o modelo não foi enviado. Tente de novo em "Editar evento".';
export const TEMPLATE_ERROR = 'Não foi possível enviar o modelo. Tente novamente.';
export const TEMPLATE_NOT_PDF = 'Envie o modelo em um arquivo PDF.';
export const TEMPLATE_TOO_LARGE = 'O arquivo passa de 10 MB. Escolha um arquivo menor.';
export const ATTENDANCE_HINT = 'Só pode ser alterado até o último dia do evento.';

/** API codes whose pt-BR `message` is shown as it comes. */
const API_CODES = [
  'invalid_event_period',
  'event_too_long',
  'level_only_for_competitions',
  'website_requires_open_event',
  'category_not_found',
  'event_cancelled',
  'event_attendance_locked',
  'attendance_month_closed',
  'event_has_attendance',
  'event_has_participants',
  'event_not_found',
  'invalid_file',
  'file_too_large',
  'file_type_not_allowed',
  'rate_limited',
  'forbidden',
];

export const eventErrorMessage = (error: unknown, fallback: string): string =>
  messageForError(error, API_CODES, fallback);

export const participantsLabel = (count: number): string =>
  count === 1 ? '1 participante' : `${count} participantes`;
