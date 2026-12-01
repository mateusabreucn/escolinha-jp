import { z } from 'zod';
import { MAX_COMMENT_LENGTH, optionalText, requiredText } from './content.js';
import { MOODS } from './labels.js';

/** One typed repetition of an item that records a result (M5-D7). The API parses `text` per measurement. */
export const feedbackResultSchema = z.object({
  itemId: z.uuid(),
  setNumber: z.number().int().min(1),
  text: requiredText(50),
});

/** The body of `PUT /assignments/:id/feedback/:athleteId` (M5-D13). Empty repetitions are left out. */
export const feedbackBodySchema = z
  .object({
    completed: z.boolean(),
    rpe: z.number().int().min(1).max(10).nullish(),
    mood: z.enum(MOODS).nullish(),
    hasPain: z.boolean().nullish(),
    painLocation: optionalText(200),
    comment: optionalText(MAX_COMMENT_LENGTH),
    results: z.array(feedbackResultSchema).max(500).default([]),
  })
  .superRefine((body, ctx) => {
    if (body.painLocation && body.hasPain !== true) {
      ctx.addIssue({
        code: 'custom',
        path: ['painLocation'],
        message: 'a pain location needs hasPain to be true',
      });
    }
    const seen = new Set<string>();
    body.results.forEach((result, index) => {
      const key = `${result.itemId}:${result.setNumber}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['results', index],
          message: 'one result per item and repetition',
        });
      }
      seen.add(key);
    });
  });
export type FeedbackBody = z.infer<typeof feedbackBodySchema>;
