import type { AttendanceStatus } from './labels.js';

/** One record of an athlete in one of a day's sessions. */
export interface DailyFrequencyRecord {
  /** What the record counts as (`countedStatus`), never the stored mark. */
  effectiveStatus: AttendanceStatus | null;
  /** Set when the athlete was removed from that roll call (M6-D9). */
  removedAt: Date | string | null;
}

/**
 * The attendance of one athlete on one day (M6-D17), from every record of that day's sessions.
 * Removed records and records with no status are ignored. `null` means the day was not expected;
 * otherwise present if any is present, excused if every one is excused, absent otherwise.
 */
export function dailyFrequency(records: readonly DailyFrequencyRecord[]): AttendanceStatus | null {
  const statuses = records
    .filter((record) => record.removedAt === null)
    .map((record) => record.effectiveStatus)
    .filter((status) => status !== null);
  if (statuses.length === 0) return null;
  if (statuses.includes('present')) return 'present';
  return statuses.every((status) => status === 'excused') ? 'excused' : 'absent';
}

export interface MonthlySummary {
  /** Days, not sessions. */
  present: number;
  absent: number;
  excused: number;
  /** Present, absent and excused days. */
  expectedDays: number;
  /** Present ÷ (expected − excused), a whole number rounded half up; `null` when that is 0. */
  percentage: number | null;
}

/**
 * One athlete's month (M6-D18) from the `dailyFrequency` of each of its days; `null` days are not
 * expected and count for nothing.
 */
export function monthlySummary(days: readonly (AttendanceStatus | null)[]): MonthlySummary {
  const count = (status: AttendanceStatus) => days.filter((day) => day === status).length;
  const present = count('present');
  const absent = count('absent');
  const excused = count('excused');
  const counted = present + absent;
  return {
    present,
    absent,
    excused,
    expectedDays: counted + excused,
    // floor(100p/c + 1/2) in whole numbers: a floating point quotient can fall just under a half.
    percentage: counted === 0 ? null : Math.floor((200 * present + counted) / (2 * counted)),
  };
}

/**
 * Whether the athlete is below the low-attendance threshold (a whole percentage). It compares the
 * exact fraction, not the rounded `percentage`, and applies only with at least `minDays` expected
 * days. A month with a denominator of 0 is never below.
 */
export function isBelowThreshold(
  summary: MonthlySummary,
  threshold: number,
  minDays: number,
): boolean {
  const counted = summary.expectedDays - summary.excused;
  if (summary.expectedDays < minDays) return false;
  // present/counted < threshold/100, cross-multiplied to stay in whole numbers (0 < 0 when nothing
  // counts).
  return summary.present * 100 < threshold * counted;
}
