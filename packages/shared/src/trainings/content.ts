import { z } from 'zod';
import { RESULT_MEASUREMENTS } from '../marks/mark.js';
import { BLOCK_KINDS, TRAINING_MODES } from './labels.js';

// Postgres text cannot store the null character; reject it before it reaches the database.
const hasNoNul = (value: string) => !value.includes('\u0000');
const NUL_MESSAGE = 'must not contain a null character';

/** Required text: trimmed, 1..max characters, no null character. */
export const requiredText = (max: number) =>
  z.string().trim().min(1).max(max).refine(hasNoNul, NUL_MESSAGE);

/** Optional text: trimmed, at most max characters; `null` and absent are both allowed. */
export const optionalText = (max: number) =>
  z.string().trim().max(max).refine(hasNoNul, NUL_MESSAGE).nullish();

const position = z.number().int().min(1);

export const trainingItemSchema = z
  .object({
    position,
    exercise: requiredText(200),
    sets: z.number().int().min(1).max(100).nullish(),
    reps: optionalText(100),
    distance: optionalText(100),
    target: optionalText(100),
    rest: optionalText(100),
    notes: optionalText(2000),
    recordsResult: z.boolean().default(false),
    resultMeasurement: z.enum(RESULT_MEASUREMENTS).nullish(),
    /**
     * The discipline the recorded repetitions count for (M7-D20, D21). Absent: the item keeps the
     * link of the stored item it matches (same block kind, exercise, distance and measurement), so
     * an editor that does not know the field never erases a link; `null` clears it.
     */
    disciplineId: z.uuid().nullish(),
  })
  .superRefine((item, ctx) => {
    if (item.recordsResult && !item.resultMeasurement) {
      ctx.addIssue({
        code: 'custom',
        path: ['resultMeasurement'],
        message: 'an item that records a result must say what it measures',
      });
    }
    if (!item.recordsResult && item.disciplineId) {
      ctx.addIssue({
        code: 'custom',
        path: ['disciplineId'],
        message: 'only an item that records a result counts for a discipline',
      });
    }
    if (!item.recordsResult && item.resultMeasurement) {
      ctx.addIssue({
        code: 'custom',
        path: ['resultMeasurement'],
        message: 'only an item that records a result has a measurement',
      });
    }
  });

export const trainingBlockSchema = z
  .object({
    kind: z.enum(BLOCK_KINDS),
    position,
    items: z.array(trainingItemSchema).max(100).default([]),
  })
  .superRefine((block, ctx) => {
    const seen = new Set<number>();
    block.items.forEach((item, index) => {
      if (seen.has(item.position)) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', index, 'position'],
          message: 'item positions must be unique within a block',
        });
      }
      seen.add(item.position);
    });
  });

/** The body of `PUT /trainings/:id/content`: a full replace of mode, blocks and items (M5-D6). */
export const trainingContentSchema = z
  .object({
    mode: z.enum(TRAINING_MODES),
    blocks: z.array(trainingBlockSchema).max(20).default([]),
  })
  .superRefine((content, ctx) => {
    const seen = new Set<number>();
    content.blocks.forEach((block, index) => {
      if (seen.has(block.position)) {
        ctx.addIssue({
          code: 'custom',
          path: ['blocks', index, 'position'],
          message: 'block positions must be unique within a training',
        });
      }
      seen.add(block.position);
    });
  });
export type TrainingContent = z.infer<typeof trainingContentSchema>;

/** Most characters of a comment under a feedback (M5-D12). */
export const MAX_COMMENT_LENGTH = 2000;

/** The body of a comment under an answer: plain text, trimmed, 1 to 2000 characters. */
export const commentBodySchema = z.object({ body: requiredText(MAX_COMMENT_LENGTH) });
export type CommentBody = z.infer<typeof commentBodySchema>;
