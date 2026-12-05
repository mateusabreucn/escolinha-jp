import {
  ATTENDANCE_STATUSES,
  JUSTIFICATION_STATUSES,
  monthReopenBodySchema as sharedReopenBody,
} from '@escolinha/shared';
import { z } from 'zod';
import { monthSchema, nullableEnum } from './frequency.schemas.js';

// Requests

export const monthParamsSchema = z.object({ month: monthSchema });

/** `POST /attendance/months/:month/reopen`: the shared schema, so the panel validates the same. */
export const monthReopenBodySchema = sharedReopenBody;

// Responses

const person = z.object({ userId: z.uuid(), fullName: z.string() });
const athlete = z.object({ id: z.uuid(), fullName: z.string() });
const attendanceStatus = nullableEnum(ATTENDANCE_STATUSES);
const justificationStatus = nullableEnum(JUSTIFICATION_STATUSES);

/**
 * One write in a month while it was reopened, or a decision made after its close (M6-D12): who,
 * when, which athlete, before → after. Never a justification reason, a note or a removal reason.
 */
export const attendanceMonthChangeSchema = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('attendance'),
      /** A mark changed (first marks included), an athlete added, an athlete removed. */
      action: z.enum(['attendance.update', 'attendance.athlete_add', 'attendance.athlete_remove']),
      at: z.iso.datetime(),
      /** Null for a system write. */
      author: person.nullable(),
      athlete,
      /** The roll call's day. */
      date: z.iso.date(),
      /** The stored mark before and after; both null for a removal. */
      before: attendanceStatus,
      after: attendanceStatus,
    }),
    z.object({
      kind: z.literal('justification'),
      action: z.enum(['attendance_justification.submit', 'attendance_justification.decide']),
      at: z.iso.datetime(),
      author: person.nullable(),
      athlete,
      fromDate: z.iso.date(),
      toDate: z.iso.date(),
      /** The justification's status before (null when submitted) and after. */
      before: justificationStatus,
      after: justificationStatus,
    }),
  ])
  .meta({ id: 'AttendanceMonthChange' });

/** One reopening (M6-D12), with the writes made through it the caller may see (M6-D19). */
export const attendanceMonthReopeningSchema = z
  .object({
    id: z.uuid(),
    reason: z.string(),
    reopenedAt: z.iso.datetime(),
    reopenedBy: person,
    /** When it ends on its own, 7 days after it was opened. */
    closesAt: z.iso.datetime(),
    /** Set by "Fechar mês", or at `closesAt` once a later reopening found it expired. */
    closedAt: z.iso.datetime().nullable(),
    /** Who used "Fechar mês"; null when it ended on its own or is still active. */
    closedBy: person.nullable(),
    /** Writes go through it now. */
    active: z.boolean(),
    changes: z.array(attendanceMonthChangeSchema),
  })
  .meta({ id: 'AttendanceMonthReopening' });

/** `GET /attendance/months/:month` (M6-D11, D12). */
export const attendanceMonthSchema = z
  .object({
    month: z.string(),
    status: z.enum(['open', 'closed', 'reopened']),
    /** The last day the month takes writes without a reopening: day 5 of the next month. */
    closeDate: z.iso.date(),
    /** Oldest first. */
    reopenings: z.array(attendanceMonthReopeningSchema),
    /** Justification decisions made while the month was closed and not reopened (M6-D11). */
    decidedAfterClose: z.array(attendanceMonthChangeSchema),
  })
  .meta({ id: 'AttendanceMonth' });
