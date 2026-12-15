import type { AttendanceStatus } from '@escolinha/shared';

/**
 * What each count of days is called on the athlete's month, the report and the roll call (the
 * glossary: "Presença", "Falta", "Falta justificada"). One map, so the three screens say the same.
 */
export const dayCountLabels: Record<AttendanceStatus, string> = {
  present: 'Presenças',
  absent: 'Faltas',
  excused: 'Faltas justificadas',
};

/** The roll call's fourth count: athletes nobody marked yet. */
export const UNMARKED_COUNT_LABEL = 'Sem marcação';

/** The report's column of the days the athlete was expected on. */
export const EXPECTED_DAYS_LABEL = 'Dias esperados';
