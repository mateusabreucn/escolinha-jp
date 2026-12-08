import {
  BRAZILIAN_STATES,
  COMPETITION_LEVELS,
  MARK_AUTHORS,
  MARK_CONTEXTS,
  MEASUREMENTS,
  personalMarkBodySchema,
  personalMarkUpdateSchema,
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
