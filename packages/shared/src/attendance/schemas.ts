import { z } from 'zod';
import { requiredText } from '../trainings/content.js';
import { ATTENDANCE_STATUSES } from './labels.js';

/** Most marks one batch carries; a longer offline queue is sent in several. */
export const MAX_ATTENDANCE_MARKS_PER_BATCH = 500;
/** Most characters of a justification's reason (M6-D14). */
export const MAX_JUSTIFICATION_REASON_LENGTH = 1000;

/** One tap of the roll call (M6-D7). `status: null` clears the mark. */
export const attendanceMarkSchema = z.object({
  athleteId: z.uuid(),
  status: z.enum(ATTENDANCE_STATUSES).nullable(),
  /** When it was tapped, ISO 8601 with a zone: the latest one wins. */
  markedAt: z.iso.datetime({ offset: true }),
});
export type AttendanceMark = z.infer<typeof attendanceMarkSchema>;

/**
 * The body of `PUT /attendance/sessions/:id/records` (M6-D7). An athlete may appear more than once:
 * each mark is judged alone.
 */
export const attendanceMarksBodySchema = z.object({
  records: z.array(attendanceMarkSchema).min(1).max(MAX_ATTENDANCE_MARKS_PER_BATCH),
});
export type AttendanceMarksBody = z.infer<typeof attendanceMarksBodySchema>;

/**
 * The fields of a justification submission (M6-D14); the attachment travels beside them. The period
 * rules need today's date and the open months: see `justificationPeriodErrors`.
 */
export const attendanceJustificationBodySchema = z.object({
  fromDate: z.iso.date(),
  toDate: z.iso.date(),
  reason: requiredText(MAX_JUSTIFICATION_REASON_LENGTH),
});
export type AttendanceJustificationBody = z.infer<typeof attendanceJustificationBodySchema>;

/** Most characters of the reason of a month reopening (M6-D12). */
export const MAX_MONTH_REOPEN_REASON_LENGTH = 500;

/** The body of `POST /attendance/months/:month/reopen`: the reason is mandatory (M6-D12). */
export const monthReopenBodySchema = z.object({
  reason: requiredText(MAX_MONTH_REOPEN_REASON_LENGTH),
});
export type MonthReopenBody = z.infer<typeof monthReopenBodySchema>;

/** Most characters of an email address (RFC 5321 path limit). */
const MAX_EMAIL_LENGTH = 254;

/**
 * The body of `PATCH /settings/attendance` (M6-D23): any of the three fields, at least one. An
 * empty notice email means none (the monthly report is then not sent, M6-D21).
 */
export const attendanceSettingsBodySchema = z
  .strictObject({
    lowAttendanceThreshold: z.number().int().min(1).max(100).optional(),
    lowAttendanceMinDays: z.number().int().min(1).max(31).optional(),
    noticeEmail: z
      .union([
        z.literal('').transform(() => null),
        z
          .string()
          .trim()
          .max(MAX_EMAIL_LENGTH)
          .pipe(z.union([z.literal(''), z.email()])),
        z.null(),
      ])
      .transform((value) => (value === '' ? null : value))
      .optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo.' });
export type AttendanceSettingsBody = z.infer<typeof attendanceSettingsBodySchema>;
