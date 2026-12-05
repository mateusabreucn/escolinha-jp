import { describe, expect, it } from 'vitest';
import {
  MAX_ATTENDANCE_MARKS_PER_BATCH,
  MAX_JUSTIFICATION_REASON_LENGTH,
  MAX_MONTH_REOPEN_REASON_LENGTH,
  attendanceJustificationBodySchema,
  attendanceSettingsBodySchema,
  monthReopenBodySchema,
  attendanceMarkSchema,
  attendanceMarksBodySchema,
} from './schemas.js';

const ATHLETE = '0198c7a0-0000-7000-8000-000000000001';
const mark = { athleteId: ATHLETE, status: 'present', markedAt: '2026-12-04T20:15:30.123Z' };

describe('attendanceMarksBodySchema (M6-D7)', () => {
  it.each(['present', 'absent', 'excused', null])('accepts the status %s', (status) => {
    const parsed = attendanceMarksBodySchema.parse({ records: [{ ...mark, status }] });
    expect(parsed.records[0]?.status).toBe(status);
  });

  it('accepts a tap time with an explicit offset', () => {
    const markedAt = '2026-12-04T17:15:30-03:00';
    expect(attendanceMarkSchema.parse({ ...mark, markedAt }).markedAt).toBe(markedAt);
  });

  it.each([
    ['a status outside the enum', { ...mark, status: 'not_marked' }],
    [
      'a missing status (clearing is an explicit null)',
      { athleteId: ATHLETE, markedAt: mark.markedAt },
    ],
    ['a tap time with no zone', { ...mark, markedAt: '2026-12-04T20:15:30' }],
    ['a tap time that is only a date', { ...mark, markedAt: '2026-12-04' }],
    ['a tap time on a day that does not exist', { ...mark, markedAt: '2026-02-30T10:00:00Z' }],
    ['a missing tap time', { athleteId: ATHLETE, status: 'present' }],
    ['an athlete id that is not a uuid', { ...mark, athleteId: '1' }],
  ])('refuses %s', (_name, body) => {
    expect(attendanceMarkSchema.safeParse(body).success).toBe(false);
  });

  it('keeps several taps on the same athlete, for last-write-wins to judge', () => {
    const records = [mark, { ...mark, status: 'absent', markedAt: '2026-12-04T20:16:00Z' }];
    expect(attendanceMarksBodySchema.parse({ records }).records).toHaveLength(2);
  });

  it('takes from 1 mark up to the batch limit', () => {
    expect(MAX_ATTENDANCE_MARKS_PER_BATCH).toBe(500);
    const batch = (size: number) => ({ records: Array.from({ length: size }, () => mark) });
    expect(attendanceMarksBodySchema.safeParse(batch(0)).success).toBe(false);
    expect(attendanceMarksBodySchema.safeParse(batch(1)).success).toBe(true);
    expect(attendanceMarksBodySchema.safeParse(batch(500)).success).toBe(true);
    expect(attendanceMarksBodySchema.safeParse(batch(501)).success).toBe(false);
  });
});

describe('attendanceJustificationBodySchema (M6-D14)', () => {
  const body = { fromDate: '2026-12-04', toDate: '2026-12-06', reason: 'Consulta médica' };
  const accepts = (patch: Record<string, unknown>) =>
    attendanceJustificationBodySchema.safeParse({ ...body, ...patch }).success;

  it('accepts a period and trims the reason', () => {
    expect(attendanceJustificationBodySchema.parse({ ...body, reason: '  Viagem  ' })).toEqual({
      ...body,
      reason: 'Viagem',
    });
  });

  it('takes a reason of 1 to 1000 characters, counted after trimming', () => {
    expect(MAX_JUSTIFICATION_REASON_LENGTH).toBe(1000);
    expect(accepts({ reason: 'a' })).toBe(true);
    expect(accepts({ reason: 'a'.repeat(1000) })).toBe(true);
    expect(accepts({ reason: ` ${'a'.repeat(1000)} ` })).toBe(true);
    expect(accepts({ reason: 'a'.repeat(1001) })).toBe(false);
    expect(accepts({ reason: '' })).toBe(false);
    expect(accepts({ reason: '   ' })).toBe(false);
  });

  it('refuses a reason with a null character', () => {
    expect(accepts({ reason: 'a\u0000b' })).toBe(false);
  });

  it.each([
    ['fromDate', '2026-02-30'],
    ['toDate', '06/12/2026'],
    ['fromDate', undefined],
    ['toDate', undefined],
    ['reason', undefined],
  ])('refuses %s = %j', (field, value) => {
    expect(accepts({ [field]: value })).toBe(false);
  });
});

describe('monthReopenBodySchema (M6-D12)', () => {
  it('trims and accepts a reason of up to 500 characters', () => {
    expect(monthReopenBodySchema.parse({ reason: '  Correção  ' }).reason).toBe('Correção');
    expect(
      monthReopenBodySchema.parse({ reason: 'x'.repeat(MAX_MONTH_REOPEN_REASON_LENGTH) }),
    ).toBeTruthy();
  });

  it.each([{}, { reason: '' }, { reason: '   ' }, { reason: 'x'.repeat(501) }])(
    'refuses %o',
    (body) => {
      expect(monthReopenBodySchema.safeParse(body).success).toBe(false);
    },
  );
});

describe('attendanceSettingsBodySchema (M6-D23)', () => {
  it.each([
    [{ lowAttendanceThreshold: 1 }],
    [{ lowAttendanceThreshold: 100 }],
    [{ lowAttendanceMinDays: 1 }],
    [{ lowAttendanceMinDays: 31 }],
    [{ noticeEmail: 'gestao@example.org' }],
    [{ noticeEmail: null }],
  ])('accepts %o', (body) => {
    expect(attendanceSettingsBodySchema.safeParse(body).success).toBe(true);
  });

  it('turns an empty or blank notice email into none', () => {
    expect(attendanceSettingsBodySchema.parse({ noticeEmail: '' }).noticeEmail).toBeNull();
    expect(attendanceSettingsBodySchema.parse({ noticeEmail: '  ' }).noticeEmail).toBeNull();
    expect(attendanceSettingsBodySchema.parse({ noticeEmail: ' a@b.org ' }).noticeEmail).toBe(
      'a@b.org',
    );
  });

  it.each([
    [{}],
    [{ lowAttendanceThreshold: 0 }],
    [{ lowAttendanceThreshold: 101 }],
    [{ lowAttendanceThreshold: 50.5 }],
    [{ lowAttendanceMinDays: 0 }],
    [{ lowAttendanceMinDays: 32 }],
    [{ noticeEmail: 'não é email' }],
    [{ noticeEmail: `${'a'.repeat(250)}@example.org` }],
    [{ other: 1 }],
  ])('refuses %o', (body) => {
    expect(attendanceSettingsBodySchema.safeParse(body).success).toBe(false);
  });
});
