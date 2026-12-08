import { ATTENDANCE_STATUSES, attendanceMarksBodySchema, requiredText } from '@escolinha/shared';
import { z } from 'zod';

// Requests

export const eventIdParamsSchema = z.object({ id: z.uuid() });
export const eventDayParamsSchema = z.object({ id: z.uuid(), date: z.iso.date() });
export const sessionIdParamsSchema = z.object({ id: z.uuid() });
export const sessionAthleteParamsSchema = z.object({ id: z.uuid(), athleteId: z.uuid() });

/** `PUT /attendance/sessions/:id/records` (M6-D7): the shared schema, so the panel queues the same. */
export const marksBodySchema = attendanceMarksBodySchema;

export const addAthleteBodySchema = z.object({ athleteId: z.uuid() });

/** Most characters of a removal reason (M6-D9). */
const REMOVAL_REASON_MAX = 200;

/** Mandatory: a removal without a reason is refused (M6-D9). */
export const removeAthleteBodySchema = z.object({ reason: requiredText(REMOVAL_REASON_MAX) });

// Responses

const status = z.enum(ATTENDANCE_STATUSES);

/**
 * One expected athlete of the roll call. Name and attendance only: no contact, health or
 * justification reason. Removed records are not listed (M6-D9).
 */
export const attendanceRecordSchema = z
  .object({
    athleteId: z.uuid(),
    fullName: z.string(),
    /** The stored mark; null = not marked yet. */
    status: status.nullable(),
    /**
     * What the record counts as (M6-D15): `present` if marked present, else `excused` if marked
     * excused or an accepted justification of the athlete covers the day, else the mark.
     */
    effectiveStatus: status.nullable(),
    /** For example "Afastado" for an athlete on leave when the roll call opened (M6-D5). */
    note: z.string().nullable(),
    /** The time of the winning tap, clamped to [opened at, server time] (M6-D7). */
    markedAt: z.iso.datetime().nullable(),
    markedBy: z.object({ userId: z.uuid(), fullName: z.string() }).nullable(),
    /** Added by hand after the roll call opened (M6-D9). */
    added: z.boolean(),
    /**
     * The athlete is excluded from this group assignment with reason `customized`: badge
     * "Treino personalizado" (M6-D5). Read now, so a later restore drops the badge, never the row.
     */
    personalized: z.boolean(),
    /**
     * Badge from the athlete's justifications covering the day (M6-D15): `accepted`
     * ("Justificado") wins over `pending` ("Justificativa pendente"); null when neither.
     */
    justification: z.enum(['accepted', 'pending']).nullable(),
  })
  .meta({ id: 'AttendanceRecord' });

const sessionFields = {
  openedAt: z.iso.datetime(),
  openedBy: z.object({ userId: z.uuid(), fullName: z.string() }),
  /** By name; removed records and athletes whose person was deleted are left out. */
  records: z.array(attendanceRecordSchema),
};

/** A training roll call with its frozen list (M6-D1, D5). */
export const attendanceSessionSchema = z
  .object({
    id: z.uuid(),
    assignmentId: z.uuid(),
    /** The assignment's date, frozen with the session (M6-D24). */
    date: z.iso.date(),
    ...sessionFields,
  })
  .meta({ id: 'AttendanceSession' });

/** The roll call of one event day (M7-D33). `personalized` is always false on its records. */
export const eventAttendanceSessionSchema = z
  .object({
    id: z.uuid(),
    eventId: z.uuid(),
    /** The event day, in Rio Verde. */
    date: z.iso.date(),
    ...sessionFields,
  })
  .meta({ id: 'EventAttendanceSession' });

/** Every day of an event, first to last, with its roll call summary or none. */
export const eventAttendanceDaysSchema = z
  .object({
    days: z.array(
      z.object({
        date: z.iso.date(),
        session: z
          .object({
            id: z.uuid(),
            /** Listed records with a status or an accepted justification of the day. */
            marked: z.int().nonnegative(),
            expected: z.int().nonnegative(),
          })
          .nullable(),
      }),
    ),
  })
  .meta({ id: 'EventAttendanceDays' });

/** The mark as the client sent it, echoed so the panel finds the queue entry it answers. */
const sentMark = {
  athleteId: z.uuid(),
  status: status.nullable(),
  /** Exactly the string the client sent. */
  markedAt: z.string(),
};

/**
 * The result of a batch (M6-D7): every mark lands in exactly one list, in the order sent.
 * `applied`: the server holds this status now (a resend of what is stored is applied too).
 * `stale`: a newer tap won; `current` is the stored value to show. `rejected`: refused with a
 * code (`athlete_not_in_session`, `athlete_removed`); the other marks were still judged.
 */
export const attendanceMarksResultSchema = z
  .object({
    applied: z.array(z.object(sentMark)),
    stale: z.array(
      z.object({
        ...sentMark,
        current: z.object({ status: status.nullable(), markedAt: z.iso.datetime().nullable() }),
      }),
    ),
    rejected: z.array(
      z.object({ ...sentMark, code: z.enum(['athlete_not_in_session', 'athlete_removed']) }),
    ),
  })
  .meta({ id: 'AttendanceMarksResult' });
