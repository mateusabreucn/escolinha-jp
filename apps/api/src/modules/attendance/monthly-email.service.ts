import type { Db } from '../../db/client.js';
import { queueEmail } from '../email/email.service.js';
import type { AttendanceMonthlyPayload } from '../email/email.templates.js';
import { attendanceSettingsFor } from '../settings/settings.service.js';
import { foundationAttendanceReport, type AttendanceReportView } from './frequency.service.js';
import { insertScheduledRun } from './monthly-email.repository.js';
import { monthlyEmailPeriod } from './monthly-email.rules.js';

/** The job's name in `scheduled_runs`; its period is the month sent, `YYYY-MM`. */
export const MONTHLY_ATTENDANCE_JOB = 'attendance_monthly';

export type MonthlyEmailOutcome = 'not_due' | 'already_run' | 'no_notice_email' | 'queued';

export interface MonthlyEmailDeps {
  now: () => Date;
  log: {
    info(data: object, message: string): void;
    warn(data: object, message: string): void;
  };
}

/**
 * What the outbox row holds (M6-D21): the report's own numbers and their sums, with names and
 * groups only. No ids of athletes, notes or justification data.
 */
function emailPayload(report: AttendanceReportView): AttendanceMonthlyPayload {
  const { month, threshold, minDays, rows } = report;
  const sum = (field: 'present' | 'absent' | 'excused' | 'expectedDays') =>
    rows.reduce((total, row) => total + row[field], 0);
  return {
    month,
    threshold,
    minDays,
    totals: {
      athletes: rows.length,
      belowThreshold: rows.filter((row) => row.belowThreshold).length,
      present: sum('present'),
      absent: sum('absent'),
      excused: sum('excused'),
      expectedDays: sum('expectedDays'),
    },
    athletes: rows.map((row) => ({
      fullName: row.athlete.fullName,
      groups: row.groups.map(({ id, name }) => ({ id, name })),
      percentage: row.percentage,
      present: row.present,
      expectedDays: row.expectedDays,
      excused: row.excused,
      belowThreshold: row.belowThreshold,
    })),
    pendingJustifications: rows.reduce((total, row) => total + row.pendingJustifications, 0),
  };
}

/**
 * Sends the monthly attendance email when it is due and was not sent yet (M6-D21, D22). The ledger
 * row and the outbox row are written in one transaction, so a month gets exactly one email across
 * restarts, instances and retries, and a failure leaves neither behind. With no notice email the
 * month is recorded without one. No actor: this is the foundation's own report to the foundation's
 * notice address, and no route calls it.
 */
export async function runMonthlyAttendanceEmail(
  db: Db,
  { now, log }: MonthlyEmailDeps,
): Promise<MonthlyEmailOutcome> {
  const moment = now();
  const period = monthlyEmailPeriod(moment);
  if (period === null) return 'not_due';

  const outcome = await db.transaction(async (tx): Promise<MonthlyEmailOutcome> => {
    // The ledger row comes first: a second instance waits on its key until this transaction ends.
    const run = { job: MONTHLY_ATTENDANCE_JOB, period, ranAt: moment };
    if (!(await insertScheduledRun(tx, run))) return 'already_run';
    const { noticeEmail } = await attendanceSettingsFor(tx);
    if (!noticeEmail) return 'no_notice_email';
    await queueEmail(tx, {
      to: noticeEmail,
      template: 'attendance_monthly',
      payload: emailPayload(await foundationAttendanceReport(tx, period, moment)),
    });
    return 'queued';
  });

  // Logged once the transaction committed, with the job and the month only.
  const data = { job: MONTHLY_ATTENDANCE_JOB, period };
  if (outcome === 'queued') log.info(data, 'monthly attendance email queued');
  if (outcome === 'no_notice_email') {
    log.warn(data, 'monthly attendance email not sent: the notice email is empty');
  }
  return outcome;
}
