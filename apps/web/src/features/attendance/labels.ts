import { monthCloseAt, monthOf } from '@escolinha/shared';
import { formatDateTime } from '@/lib/format-date-time';
import { targetPath } from './source';

export const ROLL_CALL_TITLE = 'Chamada';
export const START_ROLL_CALL = 'Fazer chamada';
export const ROLL_CALL_COMPLETE = 'Chamada completa';
export const NOT_OPEN_YET = 'A chamada abre no dia do treino.';

/** "Chamada: 12 de 15 marcados", or "Chamada completa" (M6 spec §4.2). */
export function rollCallProgress(marked: number, expected: number): string {
  if (expected > 0 && marked >= expected) return ROLL_CALL_COMPLETE;
  return `Chamada: ${marked} de ${expected} marcados`;
}

/** The path of the roll call screen of a scheduled training. */
export function rollCallPath(assignmentId: string): string {
  return targetPath({ kind: 'training', assignmentId });
}

export const OPEN_STORED_ROLL_CALL = 'Abrir chamada guardada neste aparelho';

export const SAVED = 'Salvo';
export const SAVING = 'Salvando…';
export const OFFLINE_SAVE_STATE = 'Sem internet: as marcações ficam guardadas neste aparelho';

export function pendingCount(count: number): string {
  return count === 1 ? '1 pendente' : `${count} pendentes`;
}

export function failedCount(count: number): string {
  return count === 1 ? '1 não enviada' : `${count} não enviadas`;
}

export function marksWaiting(count: number): string {
  return count === 1 ? '1 marcação aguardando internet' : `${count} marcações aguardando internet`;
}

export function marksNotSent(count: number): string {
  return count === 1 ? '1 marcação não enviada' : `${count} marcações não enviadas`;
}

export function signOutWarning(count: number): string {
  return count === 1
    ? '1 marcação ainda não foi enviada e ficará guardada neste aparelho até você entrar de novo.'
    : `${count} marcações ainda não foram enviadas e ficarão guardadas neste aparelho até você entrar de novo.`;
}

export const NEVER_OPENED_OFFLINE =
  'Sem internet. Abra a chamada com internet uma vez; depois ela funciona mesmo sem sinal neste aparelho.';
export const OPEN_ERROR = 'Não foi possível abrir a chamada.';
export const OVERRIDDEN = 'Uma marcação mais recente, feita em outro aparelho, prevaleceu.';
export const PENDING_ROW = 'pendente';
export const MONTH_CLOSED = 'Mês fechado';

export function discardMarkLabel(fullName: string): string {
  return `Descartar a marcação de ${fullName}`;
}

/** The refusals of the roll call routes whose pt-BR message the API writes for the screen. */
export const ROLL_CALL_MESSAGE_CODES = [
  'assignment_not_found',
  'attendance_not_open_yet',
  'attendance_month_closed',
  'athlete_inactive',
  'athlete_not_found',
  'athlete_already_in_session',
  'athlete_not_in_session',
  'event_not_found',
  'date_outside_event',
  'event_cancelled',
  'event_attendance_disabled',
] as const;

export const EVENT_NOT_OPEN_YET = 'A chamada abre no dia do evento.';
export const EVENT_NOT_TAKEN = 'Chamada não feita';
export const EVENT_DAYS_ERROR = 'Não foi possível carregar a chamada.';

/** "Dia 2 de 3": which day of the event a roll call is of. */
export function eventDayLabel(number: number, total: number): string {
  return `Dia ${number} de ${total}`;
}

const day = (instant: Date) => formatDateTime(instant.toISOString()).slice(0, 10);

/**
 * The last day a roll call of `date` can be changed: day 5 of the next month (M6-D11).
 * `monthCloseAt` is the first closed instant (day 6, 00:00 in Rio Verde), so one millisecond back.
 */
export function lastChangeDay(date: string): string {
  return day(new Date(monthCloseAt(monthOf(date)).getTime() - 1));
}

/** The athlete's attendance: the tab of "Minha área" and of the athlete profile (M6 spec §4.2). */
export const ATTENDANCE_TAB_LABEL = 'Frequência';
export const MONTH_ERROR = 'Não foi possível carregar a frequência.';
export const MONTH_DENIED = 'Você não tem acesso à frequência deste atleta.';
export const MONTH_EMPTY = 'Nenhuma chamada neste mês.';
export const BELOW_THRESHOLD = 'Frequência abaixo do mínimo definido pela fundação.';
export const INDIVIDUAL_TRAINING = 'Treino individual';
export const PENDING_JUSTIFICATION = 'Justificativa pendente';
export const DAY_NOT_COUNTED = 'Não contou';
export const DAY_NOT_COUNTED_REASON = 'A chamada não foi feita, então este dia não entra na conta.';
