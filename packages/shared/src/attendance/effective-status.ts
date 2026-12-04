import type { AttendanceStatus } from './labels.js';

/** A period of calendar days (`YYYY-MM-DD`), both ends included. */
export interface DatePeriod {
  fromDate: string;
  toDate: string;
}

/**
 * The status a record counts with (M6-D15), derived and never stored: present if marked present;
 * otherwise excused if marked excused or an accepted justification covers the session's day;
 * otherwise absent if marked absent; otherwise `null` (not marked).
 *
 * `acceptedJustifications` are the **accepted** ones **of the record's athlete**: the caller filters
 * both. `date` is the session's day (`YYYY-MM-DD`).
 */
export function effectiveStatus(
  record: { status: AttendanceStatus | null },
  acceptedJustifications: readonly DatePeriod[],
  date: string,
): AttendanceStatus | null {
  if (record.status === 'present') return 'present';
  // ISO dates compare correctly as strings.
  const covered = acceptedJustifications.some(
    ({ fromDate, toDate }) => fromDate <= date && date <= toDate,
  );
  // An excused mark stays as it is; a covered record becomes excused whatever else it says.
  return covered ? 'excused' : record.status;
}
