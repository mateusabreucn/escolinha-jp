import type { Assignment, AssignmentDetail } from '@escolinha/api-client';
import { currentIsoWeek, isoWeekRange } from '@escolinha/shared';
import { messageForError, readApiError } from '@/features/auth/api-error';
import { formatDay } from '@/lib/format-day';

/** The menu entry and the page title (spec §4.2). */
export const WEEK_NAV_LABEL = 'Minha semana';

/** "Treino agendado" is the glossary's term for a training assignment (provisional). */
export const SCHEDULED_TITLE = 'Treinos agendados';
export const SCHEDULED_LIST_ERROR = 'Não foi possível carregar os treinos agendados.';
export const SCHEDULED_ERROR = 'Não foi possível carregar o treino agendado.';
export const SCHEDULED_NOT_FOUND = 'Treino agendado não encontrado.';
export const WEEK_ERROR = 'Não foi possível carregar a semana.';

/** Why "Editar" and "Excluir treino agendado" are gone once anyone answered (M5-D8, D19). */
export const ANSWERED_LOCK =
  'Este treino agendado já tem respostas, por isso não pode ser editado nem excluído.';

export const ACTION_ERROR = 'Não foi possível concluir a ação. Tente novamente.';
export const FORBIDDEN_ACTION = 'Você não tem permissão para fazer isto.';

export const GROUP_REQUIRED = 'Escolha um grupo.';
export const ATHLETE_REQUIRED = 'Escolha um atleta.';
export const DATE_REQUIRED = 'Informe a data.';
export const END_BEFORE_START = 'O horário de término precisa ser depois do início.';

/** The refusals whose pt-BR message the API writes for the screen (assignments service). */
const API_MESSAGE_CODES = [
  'assignment_has_attendance',
  'assignment_has_feedback',
  'assignment_not_found',
  'athlete_inactive',
  'athlete_not_found',
  'athlete_not_reached',
  'coach_role_required',
  'customized_training_exists',
  'exclusion_not_found',
  'group_inactive',
  'group_not_found',
  'invalid_location',
  'invalid_time_range',
  'not_a_group_assignment',
] as const;

/**
 * The pt-BR sentence for a refused assignment write. A plain 403 gets the panel's own text, and
 * anything unexpected the generic one, so no raw server text reaches the screen.
 */
export function assignmentErrorMessage(error: unknown): string {
  if (readApiError(error)?.code === 'forbidden') return FORBIDDEN_ACTION;
  return messageForError(error, API_MESSAGE_CODES, ACTION_ERROR);
}

const DAY_MS = 86_400_000;

/** Midday UTC of a calendar day: the same day in Rio Verde, so date maths ignores the device. */
function middayOf(day: string): Date {
  return new Date(`${day}T12:00:00.000Z`);
}

/** `2026-12-28` plus 7 days is `2027-01-04`. */
export function addDays(day: string, days: number): string {
  return new Date(middayOf(day).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** The ISO week (`YYYY-Www`, Monday to Sunday) that holds a calendar day (M5-D20). */
export function weekOfDay(day: string): string {
  return currentIsoWeek(middayOf(day));
}

export function shiftWeek(week: string, weeks: number): string {
  return weekOfDay(addDays(isoWeekRange(week).start, weeks * 7));
}

const WEEKDAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' });

/** `quarta-feira, 02/12`. */
export function dayHeading(day: string): string {
  return `${WEEKDAY.format(middayOf(day))}, ${formatDay(day).slice(0, 5)}`;
}

/** `quarta-feira, 02/12/2026`. */
export function longDay(day: string): string {
  return `${WEEKDAY.format(middayOf(day))}, ${formatDay(day)}`;
}

export function timeRange({ startTime, endTime }: Pick<Assignment, 'startTime' | 'endTime'>) {
  if (startTime && endTime) return `${startTime} às ${endTime}`;
  if (startTime) return `A partir de ${startTime}`;
  if (endTime) return `Até ${endTime}`;
  return 'Sem horário';
}

export function locationName({ location }: Pick<Assignment, 'location'>): string {
  return location?.name ?? 'Sem local';
}

export function targetName(target: Assignment['target']): string {
  return target.kind === 'group' ? target.group.name : target.athlete.fullName;
}

type AthleteStatus = AssignmentDetail['reached'][number]['status'];

/** Shown next to a reached athlete who is not simply active. */
export const reachedStatusLabels: Record<AthleteStatus, string | null> = {
  active: null,
  on_leave: 'Afastado',
  inactive: 'Inativo',
};

/** The exclusion reason the API writes when it customizes the training for the athlete (M5-D10). */
export const CUSTOMIZED_REASON = 'customized';
export const CUSTOMIZED_LABEL = 'Treino personalizado';

/** The row of an athlete whose personalized copy is still scheduled: no restore until it goes. */
export const PERSONALIZED_LINK = 'Ver treino personalizado';
export const PERSONALIZED_DELETE_FIRST = 'Para restaurar, exclua antes o treino personalizado.';
export const PERSONALIZED_ANSWERED = 'O atleta já respondeu o treino personalizado.';
export const PERSONALIZED_BY_OTHER = 'Treino personalizado por outro(a) treinador(a).';

export function answersCount(answered: number, reached: number): string {
  return `${answered}/${reached} respostas`;
}
