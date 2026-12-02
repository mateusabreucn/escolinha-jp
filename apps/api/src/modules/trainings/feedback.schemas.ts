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
 * One comment under an answer (M5-D12, DEV-172): plain text, with its author by name only.
 * `editedAt` marks an edited comment. A deleted one keeps its place, author and dates, with
 * `deletedAt` set and `body` null. `canEdit` and `canDelete` say what the caller may do with it,
 * computed by the same rules the writes enforce, so the panel never guesses.
 */
export const feedbackCommentSchema = z
  .object({
    id: z.uuid(),
    author: z.object({ userId: z.uuid(), name: z.string() }),
    body: z.string().nullable(),
    createdAt: z.iso.datetime(),
    editedAt: z.iso.datetime().nullable(),
    deletedAt: z.iso.datetime().nullable(),
    canEdit: z.boolean(),
    canDelete: z.boolean(),
  })
  .meta({ id: 'FeedbackComment' });

/**
 * The thread, oldest first. `canPost` is false for a guardian while the athlete has an active
 * login: they read the thread but do not write in it (DEV-172).
 */
export const feedbackCommentThreadSchema = z
  .object({ canPost: z.boolean(), comments: z.array(feedbackCommentSchema) })
  .meta({ id: 'FeedbackCommentThread' });

export const feedbackCommentParamsSchema = feedbackParamsSchema.extend({ commentId: z.uuid() });
