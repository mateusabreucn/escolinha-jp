import {
  JUSTIFICATION_STATUSES,
  MAX_JUSTIFICATION_REASON_LENGTH,
  optionalText,
} from '@escolinha/shared';
import { z } from 'zod';

// Requests

export const justificationIdParamsSchema = z.object({ id: z.uuid() });

/** Most characters of a decision note (M6-D14). */
export const MAX_DECISION_NOTE_LENGTH = 500;

/**
 * `POST /athletes/:id/attendance/justifications` as multipart/form-data. The handler reads the parts
 * itself after the permission check (`readJustification`) and validates the fields with the shared
 * `attendanceJustificationBodySchema`; this schema only documents them.
 */
export const submitJustificationBodySchema = z.object({
  fromDate: z.iso.date().describe('First day covered'),
  toDate: z.iso.date().describe('Last day covered; the same as fromDate for one day'),
  reason: z.string().max(MAX_JUSTIFICATION_REASON_LENGTH),
  file: z
    .file()
    .optional()
    .describe('Optional PDF, JPEG or PNG, at most 10 MB; the type is read from the content'),
});

/** `POST /attendance/justifications/:id/decision` (M6-D14). */
export const decisionBodySchema = z.object({
  decision: z.enum(['accepted', 'refused']),
  note: optionalText(MAX_DECISION_NOTE_LENGTH),
});
export type DecisionBody = z.infer<typeof decisionBodySchema>;

/**
 * The decider's queue: only `pending` for now (M6 spec §5). Other statuses can be added later
 * without changing the response.
 */
export const justificationQueueQuerySchema = z.object({
  status: z.enum(['pending']).default('pending'),
});

// Responses

const person = z.object({ userId: z.uuid(), fullName: z.string() });

/**
 * One justification (M6-D14). The reason, the note and the file are health tier (M6-D19): this is
 * sent only to the people who may `read` the athlete's justifications.
 */
export const attendanceJustificationSchema = z
  .object({
    id: z.uuid(),
    athlete: z.object({ id: z.uuid(), fullName: z.string() }),
    fromDate: z.iso.date(),
    toDate: z.iso.date(),
    reason: z.string(),
    status: z.enum(JUSTIFICATION_STATUSES),
    submittedAt: z.iso.datetime(),
    submittedBy: person,
    /** Set while `accepted` or `refused`; null when pending or cancelled. */
    decidedAt: z.iso.datetime().nullable(),
    decidedBy: person.nullable(),
    decisionNote: z.string().nullable(),
    /** The attachment, downloaded from `GET /attendance/justifications/:id/file`. */
    file: z
      .object({ originalName: z.string(), mimeType: z.string(), sizeBytes: z.number().int() })
      .nullable(),
    /**
     * Computed by the server for the caller: they may accept or refuse it now (a decider, not
     * cancelled, and for a decided one every month of the period still open, M6-D11).
     */
    canDecide: z.boolean(),
    /** Computed by the server for the caller: they submitted it, it is pending, they still read the athlete. */
    canCancel: z.boolean(),
  })
  .meta({ id: 'AttendanceJustification' });

export const attendanceJustificationListSchema = z
  .object({ justifications: z.array(attendanceJustificationSchema) })
  .meta({ id: 'AttendanceJustificationList' });

export const justificationFileContentSchema = z.file().describe('The attachment, served inline');
