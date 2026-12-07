import { effectiveStatus, type DatePeriod } from './effective-status.js';
import type { AttendanceStatus } from './labels.js';
import { monthCloseAt, monthOf, type AttendanceMonthStatus } from './month.js';

/**
 * Whether a roll call was taken (M6-D17): a record that was not removed is marked present or
 * absent. Excused marks alone ("Afastado" included) do not take it. Give it **every** record of the
 * session, whoever the caller is computing for.
 */
export function isRollCallTaken(
  records: readonly { status: AttendanceStatus | null; removedAt: Date | string | null }[],
): boolean {
  return records.some(
    ({ status, removedAt }) => removedAt === null && (status === 'present' || status === 'absent'),
  );
}

/**
 * What a record counts as in the frequency (M6-D17). Nothing, whatever excuses it, when its roll
 * call was not taken (`isRollCallTaken`). Otherwise its `effectiveStatus`, except that a record with
 * none is absent once its month's deadline passed (`monthCloseAt`). A reopening does not move that
 * deadline. Derived on read, never stored: the roll call screen shows `effectiveStatus` instead.
 */
export function countedStatus(
  record: { status: AttendanceStatus | null },
  acceptedJustifications: readonly DatePeriod[],
  date: string,
  { rollCallTaken, now }: { rollCallTaken: boolean; now: Date },
): AttendanceStatus | null {
  if (!rollCallTaken) return null;
  const status = effectiveStatus(record, acceptedJustifications, date);
  if (status !== null) return status;
  return now >= monthCloseAt(monthOf(date)) ? 'absent' : null;
}

/**
 * How many roll calls of an athlete are "chamada incompleta" (M6-D17): those with no
 * `effectiveStatus` while the month is open or reopened. A closed month has none.
 */
export function incompleteRecords(
  effectiveStatuses: readonly (AttendanceStatus | null)[],
  month: AttendanceMonthStatus,
): number {
  if (month === 'closed') return 0;
  return effectiveStatuses.filter((status) => status === null).length;
}
