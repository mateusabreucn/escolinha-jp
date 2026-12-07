import { client } from '@escolinha/api-client';
import {
  MAX_JUSTIFICATION_DAYS_AHEAD,
  MAX_JUSTIFICATION_PERIOD_DAYS,
  MAX_JUSTIFICATION_REASON_LENGTH,
  type JustificationPeriodError,
} from '@escolinha/shared';
import { readApiError } from '@/features/auth/api-error';
import { formatDay } from '@/lib/format-day';

export const SEND_JUSTIFICATION = 'Enviar justificativa';
export const JUSTIFICATIONS_TITLE = 'Justificativas';
export const SENT_PENDING =
  'Justificativa enviada. Ela aguarda a aceitação de um(a) treinador(a) ou da gestão.';
export const SENT_ACCEPTED = 'Justificativa enviada e aceita.';
export const SEND_ERROR = 'Não foi possível enviar a justificativa. Tente novamente.';
export const LIST_ERROR = 'Não foi possível carregar as justificativas.';
export const LIST_DENIED = 'Você não tem acesso às justificativas deste atleta.';
export const CANCELLED_NOTE = 'Justificativa cancelada.';
export const CANCEL_ERROR = 'Não foi possível cancelar a justificativa. Tente novamente.';
export const QUEUE_ERROR = 'Não foi possível carregar as justificativas pendentes.';
export const QUEUE_EMPTY = 'Nenhuma justificativa pendente.';
export const QUEUE_DENIED = 'Você não tem permissão para ver isto.';
export const DECISION_ERROR = 'Não foi possível salvar a decisão. Tente novamente.';
export const FORBIDDEN = 'Você não tem permissão para fazer isto.';
export const CHANGE_DECISION = 'Mudar decisão';
export const OLD_NOTE_DROPPED =
  'A observação anterior será apagada, mesmo que você não escreva outra.';

/**
 * A decision that did not go, said above the list when its confirmation was already closed. A list
 * of several athletes also names the athlete.
 */
export function notDecided(period: string, athleteName?: string): string {
  const which = athleteName === undefined ? period : `${athleteName} (${period})`;
  return `A decisão sobre a justificativa de ${which} não foi salva. Tente novamente.`;
}

export const DATE_REQUIRED = 'Informe a data.';
export const FROM_REQUIRED = 'Informe a data inicial.';
export const TO_REQUIRED = 'Informe a data final.';
export const REASON_REQUIRED = 'Escreva o motivo.';
export const REASON_TOO_LONG = `O motivo pode ter até ${MAX_JUSTIFICATION_REASON_LENGTH} caracteres.`;
export const REASON_INVALID =
  'O motivo tem caracteres que não podem ser enviados. Escreva de novo.';

/** The shared period rules in the words the API uses for the same refusals (M6-D14). */
export const periodErrorMessages: Record<
  Exclude<JustificationPeriodError, 'month_closed'>,
  string
> = {
  invalid_date: 'Informe uma data válida.',
  to_before_from: 'A data final não pode ser anterior à data inicial.',
  period_too_long: `Uma justificativa cobre no máximo ${MAX_JUSTIFICATION_PERIOD_DAYS} dias.`,
  too_far_ahead: `A data final pode ser no máximo ${MAX_JUSTIFICATION_DAYS_AHEAD} dias depois de hoje.`,
};

/** The attachment (M6-D14): the same size cap as athlete documents; the API reads the content. */
export const ATTACHMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const ATTACHMENT_LABEL = 'Anexar arquivo (opcional)';
export const ATTACHMENT_HINT =
  'PDF ou foto (JPEG ou PNG), até 10 MB. No celular, você pode tirar a foto na hora.';
export const ATTACHMENT_TOO_LARGE = 'O arquivo passa de 10 MB. Escolha um arquivo menor.';
export const ATTACHMENT_WRONG_TYPE = 'Escolha um arquivo PDF, JPEG ou PNG.';

/** Most characters of a decision note (M6-D14); the API refuses a longer one. */
export const MAX_DECISION_NOTE_LENGTH = 500;
export const NOTE_TOO_LONG = `A observação pode ter até ${MAX_DECISION_NOTE_LENGTH} caracteres.`;

/** "02/12/2026", or "09/11/2026 a 13/11/2026". */
export function periodLabel({ fromDate, toDate }: { fromDate: string; toDate: string }): string {
  return fromDate === toDate
    ? formatDay(fromDate)
    : `${formatDay(fromDate)} a ${formatDay(toDate)}`;
}

/** The API route that streams the attachment (same origin, session cookie). Only the id is in it. */
export function justificationFileUrl(justificationId: string): string {
  return client.buildUrl({
    url: '/api/attendance/justifications/{id}/file',
    path: { id: justificationId },
  });
}

/** What the API says about a refusal worth showing as it comes (it is written for the screen). */
const SEND_REFUSALS = [
  'invalid_justification_period',
  'attendance_month_closed',
  'file_too_large',
  'file_type_not_allowed',
  'athlete_not_found',
  'invalid_justification',
  'rate_limited',
];

/**
 * A justification that did not go, said above the list when its form was already closed:
 * which one, and why when the API says so.
 */
export function notSent(period: string, error: unknown): string {
  const apiError = readApiError(error);
  let why = 'Tente novamente.';
  if (apiError?.code === 'forbidden') why = FORBIDDEN;
  else if (apiError && SEND_REFUSALS.includes(apiError.code)) why = apiError.message;
  return `A justificativa de ${period} não foi enviada. ${why}`;
}
