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
  // Participations and travel authorizations (M7-D6, D7, D9, D11).
  'participation_not_found',
  'participation_has_records',
  'athlete_not_found',
  'athlete_inactive',
  'group_not_found',
  'event_started',
  'discipline_not_found',
  'discipline_inactive',
  'travel_authorization_not_found',
  'travel_authorization_not_latest',
  'travel_authorization_decided',
  'travel_authorization_guardian_only',
  'travel_authorization_not_required',
  'travel_authorization_closed',
  'travel_authorization_under_review',
  'travel_authorization_approved',
];

export const eventErrorMessage = (error: unknown, fallback: string): string =>
  messageForError(error, API_CODES, fallback);

export const participantsLabel = (count: number): string =>
  count === 1 ? '1 participante' : `${count} participantes`;

export const PARTICIPANTS_ERROR = 'Não foi possível carregar os participantes.';
export const NO_PARTICIPANTS = 'Nenhum atleta neste evento ainda.';
export const AUTHORIZATION_ERROR = 'Não foi possível carregar a autorização.';
export const AUTHORIZATIONS_WARNING =
  'Este evento tem autorizações aprovadas. Confira se o termo ainda vale.';

/** Why a convocation left an athlete out (M7-D6). */
export const skippedReasonLabels = {
  already_participating: 'Já está no evento',
  athlete_inactive: 'Atleta inativo',
} as const;

export const authorizationsToReviewLabel = (count: number): string =>
  count === 1 ? '1 autorização para analisar' : `${count} autorizações para analisar`;

export const convokedLabel = (count: number): string => {
  if (count === 0) return 'Nenhum atleta foi adicionado.';
  return count === 1 ? '1 atleta convocado.' : `${count} atletas convocados.`;
};

export const RESULTS_ERROR = 'Não foi possível carregar os resultados.';
export const NO_RESULTS = 'Nenhum resultado lançado ainda.';
export const RESULT_SAVE_ERROR = 'Não foi possível salvar o resultado. Tente novamente.';
export const NO_PARTICIPANTS_FOR_RESULT =
  'Nenhum atleta neste evento ainda. Convoque na aba "Participantes".';

/** The refusals of the results routes whose pt-BR `message` is shown as it comes (M7-D17, D18). */
const RESULT_API_CODES = [
  'validation_failed',
  'invalid_mark',
  'invalid_wind',
  'result_status_conflict',
  'discipline_not_found',
  'category_not_found',
  'result_staff_entered',
  'forbidden',
  'event_not_found',
  'participation_not_found',
  'result_not_found',
  'result_exists',
  'event_not_started',
  'event_cancelled',
  'discipline_inactive',
  'result_date_out_of_event',
];

export const resultErrorMessage = (error: unknown, fallback: string): string =>
  messageForError(error, RESULT_API_CODES, fallback);
