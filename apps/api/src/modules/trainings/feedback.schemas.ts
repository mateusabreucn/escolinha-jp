import { z } from 'zod';
import { feedbackSchema } from './assignments.schemas.js';

// Requests. The bodies are the shared schemas: `feedbackBodySchema` and `commentBodySchema`.

export const feedbackParamsSchema = z.object({ id: z.uuid(), athleteId: z.uuid() });

// Responses

/** Every answer to one assignment, for its managers (M5-D14). Name only: no contact or document. */
export const assignmentFeedbackListSchema = z
  .array(
    z.object({
      athleteId: z.uuid(),
      fullName: z.string(),
      feedback: feedbackSchema,
      /** Comments under this answer the caller has not read (M5-D22). */
      unreadComments: z.number().int(),
    }),
  )
  .meta({ id: 'AssignmentFeedbackList' });

/**
 * One comment under an answer (M5-D12): plain text, write-once for now (editing and deleting are
 * deferred, Mateus 2026-12-02). The author by name only.
 */
export const feedbackCommentSchema = z
  .object({
    id: z.uuid(),
    author: z.object({ userId: z.uuid(), name: z.string() }),
    body: z.string(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'FeedbackComment' });

export const feedbackCommentListSchema = z.array(feedbackCommentSchema);
