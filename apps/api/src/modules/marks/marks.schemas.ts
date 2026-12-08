import {
  BRAZILIAN_STATES,
  COMPETITION_LEVELS,
  MARK_AUTHORS,
  MARK_CONTEXTS,
  MEASUREMENTS,
  personalMarkBodySchema,
  personalMarkUpdateSchema,
  RESULT_PHASES,
  TIMING_METHODS,
  TRAINING_MARK_REVIEW_ACTIONS,
  trainingMarkReviewBodySchema,
} from '@escolinha/shared';
import { z } from 'zod';

export const athleteIdParamsSchema = z.object({ id: z.uuid() });
export const personalMarkIdParamsSchema = z.object({ id: z.uuid() });

export const createPersonalMarkBodySchema = personalMarkBodySchema;
export const updatePersonalMarkBodySchema = personalMarkUpdateSchema;

/** One manual personal mark, as its writer reads it back (M7-D19). */
export const personalMarkSchema = z
  .object({
    id: z.uuid(),
    athleteId: z.uuid(),
    discipline: z.object({ id: z.uuid(), name: z.string(), measurement: z.enum(MEASUREMENTS) }),
    /** `YYYY-MM-DD`. */
    date: z.iso.date(),
    context: z.enum(MARK_CONTEXTS),
    /** As typed; `markValue` is milliseconds, millimetres or points. */
    mark: z.string(),
    markValue: z.number(),
    timing: z.enum(TIMING_METHODS).nullable(),
    /** Metres per second. */
    wind: z.number().nullable(),
    competitionName: z.string().nullable(),
    level: z.enum(COMPETITION_LEVELS).nullable(),
    city: z.string().nullable(),
    state: z.enum(BRAZILIAN_STATES).nullable(),
    position: z.number().int().nullable(),
    notes: z.string().nullable(),
    enteredAs: z.enum(MARK_AUTHORS),
    /** The caller may change and delete it. */
    canEdit: z.boolean(),
  })
  .meta({ id: 'PersonalMark' });

export type PersonalMarkView = z.infer<typeof personalMarkSchema>;

/** One repetition of an answer: the natural key of a review (M7-D22). */
export const reviewParamsSchema = z.object({
  feedbackId: z.uuid(),
  itemId: z.uuid(),
  setNumber: z.coerce.number().int().min(1).max(100),
});

export const putReviewBodySchema = trainingMarkReviewBodySchema;

/** A staff review of one training repetition; the answer itself is never changed (M7-D22). */
export const trainingMarkReviewSchema = z
  .object({
    feedbackId: z.uuid(),
    itemId: z.uuid(),
    setNumber: z.number().int(),
    action: z.enum(TRAINING_MARK_REVIEW_ACTIONS),
    /** The value the reviewer saw; the review applies only while the repetition still holds it. */
    originalValue: z.number(),
    correctedMark: z.string().nullable(),
    correctedValue: z.number().nullable(),
    reason: z.string(),
    reviewedAt: z.iso.datetime(),
  })
  .meta({ id: 'TrainingMarkReview' });

export type TrainingMarkReviewView = z.infer<typeof trainingMarkReviewSchema>;

// Records, speed, history, chart series and highlights (M7-D23 to D29)

/** `competition` = results and manual competition marks ("Só competições"). */
const originSchema = z.enum(['all', 'competition']).default('all');

export const recordsQuerySchema = z.object({ origin: originSchema });

export const marksQuerySchema = z.object({
  /** One discipline's history, with its chart series. */
  disciplineId: z.uuid().optional(),
  origin: originSchema,
  /** `YYYY-MM-DD`, both ends included. */
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});
export type MarksQuery = z.infer<typeof marksQuerySchema>;

const markDisciplineSchema = z
  .object({ id: z.uuid(), name: z.string(), measurement: z.enum(MEASUREMENTS) })
  .meta({ id: 'MarkDiscipline' });

export const MARK_SOURCES = ['competition_result', 'personal_mark', 'training'] as const;

/** What every mark shows (M7-D23, D24). */
const markFields = {
  /** Milliseconds, millimetres or points; the corrected value after a correction. */
  value: z.number(),
  /** As typed. */
  mark: z.string(),
  /** `YYYY-MM-DD`: the event's first day, the training's day or the typed date. */
  date: z.iso.date(),
  source: z.enum(MARK_SOURCES),
  origin: z.enum(MARK_CONTEXTS),
  /** The event, the training or the typed competition name. */
  title: z.string().nullable(),
  timing: z.enum(TIMING_METHODS).nullable(),
  /** Metres per second. */
  wind: z.number().nullable(),
  /** Null for a training repetition. */
  enteredAs: z.enum(MARK_AUTHORS).nullable(),
  /** "Corrigida pela equipe". */
  corrected: z.boolean(),
};

export const recordMarkSchema = z.object(markFields).meta({ id: 'RecordMark' });
export type RecordMarkView = z.infer<typeof recordMarkSchema>;

export const athleteRecordsSchema = z
  .object({
    /** The best average speed over the flat distances (M7-D25); `kmh` is not rounded. */
    speed: z
      .object({ ...markFields, discipline: markDisciplineSchema, kmh: z.number() })
      .nullable(),
    /** The chosen disciplines, or the default ones, in order (M7-D26). */
    highlights: z.array(
      z.object({ discipline: markDisciplineSchema, record: recordMarkSchema.nullable() }),
    ),
    /** Every discipline with a counted mark, by distance and name. */
    records: z.array(z.object({ discipline: markDisciplineSchema, record: recordMarkSchema })),
  })
  .meta({ id: 'AthleteRecords' });
export type AthleteRecordsView = z.infer<typeof athleteRecordsSchema>;

const entryFields = {
  ...markFields,
  discipline: markDisciplineSchema,
  /** False for an excluded repetition and a relay: listed, never a record. */
  countsForRecords: z.boolean(),
};

const resultEntrySchema = z
  .object({
    ...entryFields,
    source: z.literal('competition_result'),
    resultId: z.uuid(),
    eventId: z.uuid(),
    phase: z.enum(RESULT_PHASES),
  })
  .meta({ id: 'CompetitionMarkEntry' });

const personalEntrySchema = z
  .object({
    ...entryFields,
    source: z.literal('personal_mark'),
    personalMarkId: z.uuid(),
    level: z.enum(COMPETITION_LEVELS).nullable(),
    city: z.string().nullable(),
    state: z.enum(BRAZILIAN_STATES).nullable(),
    position: z.number().int().nullable(),
    notes: z.string().nullable(),
    /** The caller may change and delete it. */
    canEdit: z.boolean(),
  })
  .meta({ id: 'PersonalMarkEntry' });

export const REVIEW_STATES = ['counted', 'excluded', 'corrected', 'lapsed'] as const;

const trainingEntrySchema = z
  .object({
    ...entryFields,
    source: z.literal('training'),
    feedbackId: z.uuid(),
    itemId: z.uuid(),
    setNumber: z.number().int(),
    /** What the athlete typed; `typedValue` is the `expectedValue` of a review. */
    typedMark: z.string(),
    typedValue: z.number(),
    /** `lapsed` only to who may review; the family reads it as `counted`. */
    reviewState: z.enum(REVIEW_STATES),
    /** Only to who may review. */
    reason: z.string().nullable(),
    canReview: z.boolean(),
  })
  .meta({ id: 'TrainingMarkEntry' });

export const markEntrySchema = z.discriminatedUnion('source', [
  resultEntrySchema,
  personalEntrySchema,
  trainingEntrySchema,
]);
export type MarkEntryView = z.infer<typeof markEntrySchema>;

export const athleteMarksSchema = z
  .object({
    /** One athlete's marks, newest first. */
    marks: z.array(markEntrySchema),
    /** With `disciplineId`: the best of each day, oldest first (M7-D29). */
    series: z.array(
      z.object({
        date: z.iso.date(),
        value: z.number(),
        mark: z.string(),
        origin: z.enum(MARK_CONTEXTS),
        source: z.enum(MARK_SOURCES),
        corrected: z.boolean(),
        /** This point is the discipline's record under the same origin. */
        record: z.boolean(),
      }),
    ),
    canAddMark: z.boolean(),
  })
  .meta({ id: 'AthleteMarks' });
export type AthleteMarksView = z.infer<typeof athleteMarksSchema>;

const MAX_HIGHLIGHTS = 8;

export const highlightsBodySchema = z.object({
  /** In the order to show; empty goes back to the default ones. */
  disciplineIds: z
    .array(z.uuid())
    .max(MAX_HIGHLIGHTS)
    .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, {
      message: 'Não repita provas.',
    }),
});

export const highlightsSchema = z
  .object({ disciplineIds: z.array(z.uuid()) })
  .meta({ id: 'RecordHighlights' });
