import {
  BLOCK_KINDS,
  optionalText,
  requiredText,
  RESULT_MEASUREMENTS,
  TRAINING_MODES,
  trainingContentSchema,
} from '@escolinha/shared';
import { z } from 'zod';
import { noNul } from '../../http/schemas.js';

export const trainingIdParamsSchema = z.object({ id: z.uuid() });

export const trainingItemParamsSchema = z.object({ id: z.uuid(), itemId: z.uuid() });

const TITLE_MAX = 200;
const GOAL_MAX = 2000;
const NOTES_MAX = 4000;

// Responses

/** The coach who owns the training: `userId` is what `can('trainings.update', …)` compares. */
const trainingOwnerSchema = z.object({ userId: z.uuid(), name: z.string() });

export const trainingItemSchema = z
  .object({
    id: z.uuid(),
    position: z.number().int(),
    exercise: z.string(),
    sets: z.number().int().nullable(),
    reps: z.string().nullable(),
    distance: z.string().nullable(),
    target: z.string().nullable(),
    rest: z.string().nullable(),
    notes: z.string().nullable(),
    recordsResult: z.boolean(),
    resultMeasurement: z.enum(RESULT_MEASUREMENTS).nullable(),
    /** The discipline its recorded repetitions count for in the records (M7-D20, D21). */
    disciplineId: z.uuid().nullable(),
  })
  .meta({ id: 'TrainingItem' });

export const trainingBlockSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(BLOCK_KINDS),
    position: z.number().int(),
    /** By position. */
    items: z.array(trainingItemSchema),
  })
  .meta({ id: 'TrainingBlock' });

/** A library row (M5 spec §5). */
export const trainingSummarySchema = z
  .object({
    id: z.uuid(),
    title: z.string(),
    goal: z.string().nullable(),
    mode: z.enum(TRAINING_MODES),
    owner: trainingOwnerSchema,
    /** At least one assignment: it cannot be deleted (M5-D19). */
    inUse: z.boolean(),
    hasPdf: z.boolean(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'TrainingSummary' });

export const trainingListSchema = z.array(trainingSummarySchema);

/** One training with its content (M5 spec §5). */
export const trainingSchema = z
  .object({
    id: z.uuid(),
    title: z.string(),
    goal: z.string().nullable(),
    notes: z.string().nullable(),
    mode: z.enum(TRAINING_MODES),
    owner: trainingOwnerSchema,
    /** The training this one was duplicated from, while it exists. */
    sourceTrainingId: z.uuid().nullable(),
    inUse: z.boolean(),
    /** Someone answered an assignment of it: the content is read only (M5-D6). */
    locked: z.boolean(),
    /** The uploaded PDF, downloaded from `GET /trainings/:id/pdf`. */
    pdf: z.object({ name: z.string(), sizeBytes: z.number().int() }).nullable(),
    /** By position. */
    blocks: z.array(trainingBlockSchema),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'Training' });

// Requests

export const trainingListQuerySchema = z.object({
  /** Part of the title. */
  search: noNul(z.string().trim().max(120)).optional(),
  /** Only the trainings the caller owns. */
  mine: z.enum(['true', 'false']).default('false'),
});

const trainingFields = {
  title: requiredText(TITLE_MAX),
  goal: optionalText(GOAL_MAX),
  notes: optionalText(NOTES_MAX),
};

/** Title, goal and notes, plus the content (`trainingContentSchema`): blocks may come later. */
export const createTrainingBodySchema = trainingContentSchema.safeExtend(trainingFields);

/** Title, goal and notes only; they stay editable after the first answer (M5-D6). */
export const updateTrainingBodySchema = z.object({
  title: trainingFields.title.optional(),
  goal: trainingFields.goal,
  notes: trainingFields.notes,
});

/** The full replace of mode, blocks and items (M5-D6). */
export const putTrainingContentBodySchema = trainingContentSchema;

/** `PUT /trainings/:id/items/:itemId/discipline` (M7-D21): `null` removes the link. */
export const putItemDisciplineBodySchema = z.object({ disciplineId: z.uuid().nullable() });

export const putTrainingPdfBodySchema = z.object({
  file: z.file().describe('A PDF of at most 10 MB; the type is read from the content'),
});

export const trainingPdfContentSchema = z.file().describe('The PDF, served inline');
