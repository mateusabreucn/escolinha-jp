import {
  ATHLETE_STATUSES,
  GROUP_COACH_ROLES,
  isValidIsoWeek,
  MOODS,
  optionalText,
  TRAINING_MODES,
} from '@escolinha/shared';
import { z } from 'zod';
import { trainingSchema } from './trainings.schemas.js';

// Requests

export const assignmentIdParamsSchema = z.object({ id: z.uuid() });
export const exclusionParamsSchema = z.object({ id: z.uuid(), athleteId: z.uuid() });
export const athleteIdParamsSchema = z.object({ id: z.uuid() });

/**
 * Query of `POST /assignments/:id/seen` (DEV-324): the reached athlete the caller opened it for.
 * Optional, and a query rather than a body so a call without one keeps working: without it, the
 * caller marks every reached athlete it acts for or may read.
 */
export const markSeenQuerySchema = z.object({ athleteId: z.uuid().optional() });

/** `HH:MM`, 24 hours. */
const timeOfDay = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:MM')
  .describe('HH:MM, 24 hours');

const REASON_MAX = 200;

const endsAfterStart = (times: { startTime?: string | null; endTime?: string | null }) =>
  !times.startTime || !times.endTime || times.endTime > times.startTime;

const END_AFTER_START = { message: 'endTime must be after startTime', path: ['endTime'] };

/** `{ groupId | athleteId, date, startTime?, endTime?, locationId? }` (M5-D8). */
export const createAssignmentBodySchema = z
  .object({
    groupId: z.uuid().optional(),
    athleteId: z.uuid().optional(),
    /** Past dates are allowed: recording what happened (M5-D8). */
    date: z.iso.date(),
    startTime: timeOfDay.nullish(),
    endTime: timeOfDay.nullish(),
    locationId: z.uuid().nullish(),
  })
  .refine((body) => (body.groupId === undefined) !== (body.athleteId === undefined), {
    message: 'give exactly one of groupId and athleteId',
    path: ['groupId'],
  })
  .refine(endsAfterStart, END_AFTER_START);

/** When and where; the target and the training never change. `null` clears a field. */
export const updateAssignmentBodySchema = z
  .object({
    date: z.iso.date().optional(),
    startTime: timeOfDay.nullish(),
    endTime: timeOfDay.nullish(),
    locationId: z.uuid().nullish(),
  })
  .refine(endsAfterStart, END_AFTER_START);

export const excludeBodySchema = z.object({
  athleteId: z.uuid(),
  reason: optionalText(REASON_MAX),
});

export const customizeBodySchema = z.object({ athleteId: z.uuid() });

const isoWeek = z
  .string()
  .refine(isValidIsoWeek, 'expected an ISO week that exists, YYYY-Www')
  .describe('ISO week, YYYY-Www; the current week in Rio Verde when missing');

export const weekQuerySchema = z.object({
  week: isoWeek.optional(),
  /** Only this group's assignments. */
  groupId: z.uuid().optional(),
});

export const athleteWeekQuerySchema = z.object({ week: isoWeek.optional() });

// Responses

const locationSchema = z.object({ id: z.uuid(), name: z.string() }).nullable();

/**
 * Who the assignment is for. A group comes with its coaches (by user id) so the panel can run
 * the same `can()` the API runs (M5-D8). An athlete target carries the name only.
 */
const targetSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('group'),
    group: z.object({
      id: z.uuid(),
      name: z.string(),
      color: z.string().nullable(),
      active: z.boolean(),
      coaches: z.array(z.object({ userId: z.uuid(), role: z.enum(GROUP_COACH_ROLES) })),
    }),
  }),
  z.object({
    kind: z.literal('athlete'),
    athlete: z.object({ id: z.uuid(), fullName: z.string() }),
  }),
]);

const assignmentFields = {
  id: z.uuid(),
  date: z.iso.date(),
  startTime: z.string().nullable(),
  endTime: z.string().nullable(),
  location: locationSchema,
  training: z.object({ id: z.uuid(), title: z.string(), mode: z.enum(TRAINING_MODES) }),
  target: targetSchema,
  /** The user who created it: for an athlete target, the coach who manages it (M5-D8). */
  createdBy: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
};

export const assignmentSchema = z.object(assignmentFields).meta({ id: 'Assignment' });
export const assignmentListSchema = z.array(assignmentSchema);

/** One assignment for its managers: who it reaches (M5-D9), who answered, who is excluded. */
export const assignmentDetailSchema = z
  .object({
    ...assignmentFields,
    /** By name. Name and status only: no contact, document or health field. */
    reached: z.array(
      z.object({
        athleteId: z.uuid(),
        fullName: z.string(),
        status: z.enum(ATHLETE_STATUSES),
        answered: z.boolean(),
      }),
    ),
    exclusions: z.array(
      z.object({
        athleteId: z.uuid(),
        fullName: z.string(),
        reason: z.string().nullable(),
        /**
         * For a `customized` exclusion (DEV-184): the athlete's individual assignment on the same
         * date that uses a copy of this training, whether the athlete answered it, and whether
         * the caller may open it (`assignments.read`: false when they neither coach the athlete
         * any more nor created it, and `GET /assignments/:id` answers 404). With several copies,
         * the first the caller may open. Null when none is left, when the copies are fewer than
         * the athlete's `customized` exclusions that day (the athlete is in two groups that got
         * the training and one copy was deleted: a restore is accepted, DEV-183), and for any
         * other reason.
         */
        personalized: z
          .object({ assignmentId: z.uuid(), hasFeedback: z.boolean(), canOpen: z.boolean() })
          .nullable(),
      }),
    ),
    /**
     * Whether any athlete answered, reached or not (DEV-181): an assignment with answers can no
     * longer be edited or deleted (409 `assignment_has_feedback`).
     */
    hasFeedback: z.boolean(),
    /**
     * Whether the caller may edit (`assignments.update`) or delete (`assignments.delete`) it,
     * computed by the API with the same policy as the routes (DEV-184): the panel has no
     * coached list to work them out. An answer still refuses both (409); see `hasFeedback`.
     */
    canUpdate: z.boolean(),
    canDelete: z.boolean(),
  })
  .meta({ id: 'AssignmentDetail' });

const weekRangeFields = {
  week: z.string(),
  /** Monday, `YYYY-MM-DD`. */
  start: z.iso.date(),
  /** Sunday, `YYYY-MM-DD`. */
  end: z.iso.date(),
};

/** "Minha semana" (M5-D20). */
export const assignmentWeekSchema = z
  .object({
    ...weekRangeFields,
    assignments: z.array(
      z.object({
        ...assignmentFields,
        reachedCount: z.number().int(),
        answeredCount: z.number().int(),
        /** Comments under this assignment's answers the caller has not read (M5-D22). */
        unreadComments: z.number().int(),
        /**
         * The roll call (M6 §5), or null before it opens. `expected`: listed records (not
         * removed, person not deleted); `marked`: those with a status, an athlete on leave
         * (entered excused) included.
         */
        attendance: z
          .object({
            sessionId: z.uuid(),
            marked: z.number().int(),
            expected: z.number().int(),
          })
          .nullable(),
      }),
    ),
  })
  .meta({ id: 'AssignmentWeek' });

export const customizeResultSchema = z
  .object({ trainingId: z.uuid(), assignmentId: z.uuid() })
  .meta({ id: 'CustomizeResult' });

/** The athlete's own answer (M5-D13, D14): only to those `feedback.read` allows. */
export const feedbackSchema = z
  .object({
    completed: z.boolean(),
    rpe: z.number().int().nullable(),
    mood: z.enum(MOODS).nullable(),
    hasPain: z.boolean().nullable(),
    painLocation: z.string().nullable(),
    comment: z.string().nullable(),
    results: z.array(
      z.object({
        itemId: z.uuid(),
        setNumber: z.number().int(),
        text: z.string().nullable(),
      }),
    ),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'Feedback' });

/** One athlete's training week (M5-D20): what reaches them, with the content to train from. */
export const athleteWeekSchema = z
  .object({
    athleteId: z.uuid(),
    ...weekRangeFields,
    assignments: z.array(
      z.object({
        id: z.uuid(),
        date: z.iso.date(),
        startTime: z.string().nullable(),
        endTime: z.string().nullable(),
        location: locationSchema,
        /** The group it came through; null for an individual training. */
        group: z.object({ id: z.uuid(), name: z.string() }).nullable(),
        training: trainingSchema,
        /** The caller opened it already (M5-D22). */
        seen: z.boolean(),
        /** Comments under the athlete's answer the caller has not read (M5-D22). */
        unreadComments: z.number().int(),
        /** The athlete's answer, or null when there is none or the caller may not read it. */
        feedback: feedbackSchema.nullable(),
      }),
    ),
  })
  .meta({ id: 'AthleteWeek' });
