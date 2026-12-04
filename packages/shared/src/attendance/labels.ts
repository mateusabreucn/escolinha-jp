/** Enum values mirror `docs/database/schema.dbml` (M6). Labels are the only Portuguese here. */

export const ATTENDANCE_STATUSES = ['present', 'absent', 'excused'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const JUSTIFICATION_STATUSES = ['pending', 'accepted', 'refused', 'cancelled'] as const;
export type JustificationStatus = (typeof JUSTIFICATION_STATUSES)[number];

export const attendanceStatusLabels: Record<AttendanceStatus, string> = {
  present: 'Presente',
  absent: 'Falta',
  excused: 'Justificado',
};

/** The label of a status, or of a record nobody marked (`null`). */
export function attendanceStatusLabel(status: AttendanceStatus | null): string {
  return status === null ? 'Sem marcação' : attendanceStatusLabels[status];
}

export const justificationStatusLabels: Record<JustificationStatus, string> = {
  pending: 'Pendente',
  accepted: 'Aceita',
  refused: 'Recusada',
  cancelled: 'Cancelada',
};

/** The note of a record that enters a roll call as excused because the athlete is on leave (M6-D5). */
export const ON_LEAVE_ATTENDANCE_NOTE = 'Afastado';
