import type { AttendanceMonthChange } from '@escolinha/api-client';
import {
  attendanceStatusLabel,
  auditActionLabel,
  justificationStatusLabels,
} from '@escolinha/shared';
import { formatDay } from '@/lib/format-day';
import { formatDateTime } from '@/lib/format-date-time';
import { monthName } from './month-labels';

export const FREQUENCY_NAV_LABEL = 'Frequência';
export const FREQUENCY_TITLE = 'Frequência';
export const REPORT_TAB = 'Relatório';
export const REPORT_NO_ACCESS = 'Você não tem permissão para ver esta página.';
export const REPORT_DENIED = 'Você não tem permissão para ver isto.';
export const REPORT_ERROR = 'Não foi possível carregar o relatório.';
export const MONTH_STATUS_ERROR = 'Não foi possível carregar a situação do mês.';
export const GROUPS_ERROR = 'Não foi possível carregar os grupos.';
export const REPORT_EMPTY = 'Nenhum atleta neste mês.';
export const REPORT_EMPTY_GROUP = 'Nenhum atleta deste grupo neste mês.';
export const NO_GROUP = 'Sem grupo';
export const ALL_GROUPS = 'Todos os grupos';
export const EXPORT_CSV = 'Exportar CSV';
export const EXPORT_DENIED = 'Você não tem permissão para exportar este relatório.';
export const BELOW_MINIMUM = 'Abaixo do mínimo';
export const FORBIDDEN = 'Você não tem permissão para fazer isto.';

export function pendingJustificationsLabel(count: number): string {
  return count === 1 ? '1 justificativa pendente' : `${count} justificativas pendentes`;
}

export function incompleteLabel(count: number): string {
  return count === 1 ? '1 chamada incompleta' : `${count} chamadas incompletas`;
}

export function thresholdNote(threshold: number, minDays: number): string {
  return `${BELOW_MINIMUM}: menos de ${threshold}% de frequência, com pelo menos ${minDays} dias esperados.`;
}

export function exportError(month: string): string {
  return `Não foi possível exportar o CSV de ${monthName(month)}. Tente novamente.`;
}

export function reopenError(month: string): string {
  return `Não foi possível reabrir ${monthName(month)}. Tente novamente.`;
}

export function closeError(month: string): string {
  return `Não foi possível fechar ${monthName(month)}. Tente novamente.`;
}

export function reopenedNote(month: string): string {
  return `${capital(monthName(month))} foi reaberto.`;
}

export function closedNote(month: string): string {
  return `${capital(monthName(month))} foi fechado.`;
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** `2027-01-05` as "05/01". */
export function dayAndMonth(day: string): string {
  return formatDay(day).slice(0, 5);
}

/** `2026-12-15T13:00:00Z` as "15/12 às 10:00", Brasília time. */
export function shortMoment(iso: string): string {
  const [date = '', time = ''] = formatDateTime(iso).split(' ');
  return `${date.slice(0, 5)} às ${time}`;
}

/** `2026-12-15T13:00:00Z` as "15/12/2026 10:00", Brasília time. */
export const moment = formatDateTime;

type Change = AttendanceMonthChange;

const transition = (before: string | null, after: string | null) =>
  before === null && after === null
    ? null
    : `${before ?? 'Sem marcação'} → ${after ?? 'Sem marcação'}`;

/** What one change says about the day or period and the statuses before and after. */
export function changeDetail(change: Change): { what: string; detail: string | null } {
  const what = auditActionLabel(change.action);
  if (change.kind === 'attendance') {
    const when = `Chamada de ${formatDay(change.date)}`;
    if (change.action === 'attendance.athlete_remove') return { what, detail: when };
    const statuses = transition(
      attendanceStatusLabel(change.before),
      attendanceStatusLabel(change.after),
    );
    return { what, detail: `${when}. ${statuses ?? ''}`.trim() };
  }
  const period =
    change.fromDate === change.toDate
      ? formatDay(change.fromDate)
      : `${formatDay(change.fromDate)} a ${formatDay(change.toDate)}`;
  const statuses =
    change.before === null
      ? justificationStatusLabels[change.after ?? 'pending']
      : transition(
          justificationStatusLabels[change.before],
          justificationStatusLabels[change.after ?? change.before],
        );
  return { what, detail: `Período: ${period}. ${statuses ?? ''}`.trim() };
}

export function changesSummary(count: number): string {
  return count === 1
    ? '1 alteração durante a reabertura'
    : `${count} alterações durante a reabertura`;
}

export function decidedAfterCloseSummary(count: number): string {
  return count === 1
    ? '1 justificativa decidida após o fechamento'
    : `${count} justificativas decididas após o fechamento`;
}
