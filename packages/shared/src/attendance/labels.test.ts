import { describe, expect, it } from 'vitest';
import {
  ATTENDANCE_STATUSES,
  JUSTIFICATION_STATUSES,
  ON_LEAVE_ATTENDANCE_NOTE,
  attendanceStatusLabel,
  attendanceStatusLabels,
  justificationStatusLabels,
} from './labels.js';

describe('attendance statuses', () => {
  it('uses the schema enum values', () => {
    expect(ATTENDANCE_STATUSES).toEqual(['present', 'absent', 'excused']);
    expect(JUSTIFICATION_STATUSES).toEqual(['pending', 'accepted', 'refused', 'cancelled']);
  });

  it('labels every attendance status in pt-BR', () => {
    expect(attendanceStatusLabels).toEqual({
      present: 'Presente',
      absent: 'Falta',
      excused: 'Justificado',
    });
  });

  it.each([
    ['present', 'Presente'],
    ['absent', 'Falta'],
    ['excused', 'Justificado'],
    [null, 'Sem marcação'],
  ] as const)('labels %s as "%s"', (status, label) => {
    expect(attendanceStatusLabel(status)).toBe(label);
  });

  it('labels every justification status in pt-BR', () => {
    expect(justificationStatusLabels).toEqual({
      pending: 'Pendente',
      accepted: 'Aceita',
      refused: 'Recusada',
      cancelled: 'Cancelada',
    });
  });

  it('writes the note of an athlete who is on leave as "Afastado"', () => {
    expect(ON_LEAVE_ATTENDANCE_NOTE).toBe('Afastado');
  });
});
