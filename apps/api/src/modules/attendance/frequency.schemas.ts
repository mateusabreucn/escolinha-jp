import { ATTENDANCE_STATUSES, EVENT_TYPES, isValidMonth } from '@escolinha/shared';
import { z } from 'zod';

// Requests

/** A month, `YYYY-MM` (M6-D11). */
export const monthSchema = z
  .string()
  .max(7)
  .refine(isValidMonth, { message: 'Informe o mês no formato AAAA-MM.' })
  .describe('The month, YYYY-MM');

export const athleteMonthQuerySchema = z.object({ month: monthSchema });

/** `GET /attendance/report` and `.csv`: the month and, optionally, the group that selects rows. */
export const reportQuerySchema = z.object({ month: monthSchema, groupId: z.uuid().optional() });

// Responses

const status = z.enum(ATTENDANCE_STATUSES).nullable();

/** One athlete's month (M6-D18): days, not sessions. */
export const attendanceSummarySchema = z
  .object({
    present: z.number().int(),
    absent: z.number().int(),
    excused: z.number().int(),
    /** Present, absent and excused days. */
    expectedDays: z.number().int(),
    /** Present ÷ (expected − excused), whole, rounded half up; null ("—") when that is 0. */
    percentage: z.number().int().nullable(),
    /** Below the settings' threshold, with at least its minimum expected days. */
    belowThreshold: z.boolean(),
  })
  .meta({ id: 'AttendanceSummary' });

/** One roll call of the athlete's day. No justification reason: only its badge. */
export const athleteDaySessionSchema = z
  .object({
    sessionId: z.uuid(),
    /** Null for an event roll call. */
    assignmentId: z.uuid().nullable(),
    /** Null for an event roll call. */
    training: z.object({ id: z.uuid(), title: z.string() }).nullable(),
    /** Null for an individual assignment and for an event roll call. */
    group: z.object({ id: z.uuid(), name: z.string() }).nullable(),
    /** What labels an event roll call instead of training and group (M7-D35); null otherwise. */
    event: z.object({ id: z.uuid(), title: z.string(), type: z.enum(EVENT_TYPES) }).nullable(),
    /** `HH:mm`, null when the assignment has none and for an event roll call. */
    startTime: z.string().nullable(),
    endTime: z.string().nullable(),
    /** The stored mark; null = not marked. */
    status,
    /**
     * What the session reads (M6-D15); `absent` for a blank record counted so after the deadline.
     * In a roll call that was not taken an `excused` one counts for nothing (M6-D17).
     */
    effectiveStatus: status,
    /** For example "Afastado" (M6-D5). */
    note: z.string().nullable(),
    /** `accepted` ("Justificado") wins over `pending` ("Justificativa pendente"). */
    justification: z.enum(['accepted', 'pending']).nullable(),
  })
  .meta({ id: 'AthleteAttendanceSession' });

/** `GET /athletes/:id/attendance?month=` (M6-D17, D18). */
export const athleteAttendanceMonthSchema = z
  .object({
    athlete: z.object({ id: z.uuid(), fullName: z.string() }),
    month: z.string(),
    summary: attendanceSummarySchema,
    /**
     * Each day with a roll call of the athlete (removed records left out), oldest first. `status`
     * is the day's frequency (M6-D17); null when no record of the day counts.
     */
    days: z.array(
      z.object({
        date: z.iso.date(),
        status,
        sessions: z.array(athleteDaySessionSchema),
      }),
    ),
  })
  .meta({ id: 'AthleteAttendanceMonth' });

/** One row of the report (M6-D20). */
export const attendanceReportRowSchema = attendanceSummarySchema
  .extend({
    athlete: z.object({ id: z.uuid(), fullName: z.string() }),
    /** The groups the athlete belonged to during the month, by name. */
    groups: z.array(z.object({ id: z.uuid(), name: z.string() })),
    /** Roll calls where the athlete has no status yet ("chamada incompleta"); 0 once closed. */
    incompleteSessions: z.number().int(),
    /** Pending justifications whose period touches the month. */
    pendingJustifications: z.number().int(),
  })
  .meta({ id: 'AttendanceReportRow' });

/** `GET /attendance/report` (M6-D20): below the threshold first, then by name. */
export const attendanceReportSchema = z
  .object({
    month: z.string(),
    /** The settings the flags were computed with. */
    threshold: z.number().int(),
    minDays: z.number().int(),
    rows: z.array(attendanceReportRowSchema),
  })
  .meta({ id: 'AttendanceReport' });

export const attendanceReportCsvSchema = z
  .string()
  .describe('The report as CSV: UTF-8 with BOM, semicolons, pt-BR headers');
