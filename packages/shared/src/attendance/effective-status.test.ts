import { describe, expect, it } from 'vitest';
import { effectiveStatus } from './effective-status.js';
import type { AttendanceStatus } from './labels.js';

const DATE = '2026-12-10';
const covering = { fromDate: '2026-12-08', toDate: '2026-12-12' };
const earlier = { fromDate: '2026-12-01', toDate: '2026-12-09' };
const later = { fromDate: '2026-12-11', toDate: '2026-12-15' };

describe('effectiveStatus (M6-D15)', () => {
  it.each<[string, AttendanceStatus | null, (typeof covering)[], AttendanceStatus | null]>([
    ['present with no justification', 'present', [], 'present'],
    ['present wins over an accepted justification', 'present', [covering], 'present'],
    ['excused by mark alone', 'excused', [], 'excused'],
    ['excused by mark, justification elsewhere', 'excused', [earlier], 'excused'],
    ['absent covered by a justification', 'absent', [covering], 'excused'],
    ['not marked covered by a justification', null, [covering], 'excused'],
    ['absent with no justification', 'absent', [], 'absent'],
    [
      'absent with a justification that does not reach the day',
      'absent',
      [earlier, later],
      'absent',
    ],
    ['not marked with no justification', null, [], null],
    ['not marked with a justification that does not reach the day', null, [later], null],
    ['one of several justifications covers the day', 'absent', [earlier, covering], 'excused'],
  ])('%s', (_name, status, justifications, expected) => {
    expect(effectiveStatus({ status }, justifications, DATE)).toBe(expected);
  });

  it.each([
    ['2026-12-07', 'absent'],
    ['2026-12-08', 'excused'],
    ['2026-12-12', 'excused'],
    ['2026-12-13', 'absent'],
  ])('a justification covering only part of a period: %s is %s', (date, expected) => {
    expect(effectiveStatus({ status: 'absent' }, [covering], date)).toBe(expected);
  });

  it('covers a single day justification on that day only', () => {
    const oneDay = [{ fromDate: DATE, toDate: DATE }];
    expect(effectiveStatus({ status: null }, oneDay, DATE)).toBe('excused');
    expect(effectiveStatus({ status: null }, oneDay, '2026-12-11')).toBeNull();
  });

  it('does not rewrite the record it reads', () => {
    const record = Object.freeze({ status: 'absent' as const });
    expect(effectiveStatus(record, [covering], DATE)).toBe('excused');
    expect(record.status).toBe('absent');
  });
});
