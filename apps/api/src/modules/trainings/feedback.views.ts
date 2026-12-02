import type { z } from 'zod';
import type { FeedbackRow, ResultRow } from './assignments.repository.js';
import type { feedbackSchema } from './assignments.schemas.js';
import type { CommentRecord } from './feedback.repository.js';
import type { feedbackCommentSchema } from './feedback.schemas.js';

/** One answer as the athlete week and the answers list show it (M5-D14). */
export function feedbackView(
  feedback: FeedbackRow,
  results: readonly ResultRow[],
): z.input<typeof feedbackSchema> {
  return {
    completed: feedback.completed,
    rpe: feedback.rpe,
    mood: feedback.mood,
    hasPain: feedback.hasPain,
    painLocation: feedback.painLocation,
    comment: feedback.comment,
    results: results
      .filter((result) => result.feedbackId === feedback.id)
      .map((result) => ({
        itemId: result.itemId,
        setNumber: result.setNumber,
        text: result.resultText,
      })),
    updatedAt: feedback.updatedAt.toISOString(),
  };
}

/** What the caller may do with one comment (DEV-172). */
export interface CommentFlags {
  canEdit: boolean;
  canDelete: boolean;
}

/** One comment, with its author's name (M5-D12); a deleted one without its body (DEV-172). */
export function commentView(
  comment: CommentRecord,
  flags: CommentFlags,
): z.input<typeof feedbackCommentSchema> {
  const { row } = comment;
  const deleted = row.deletedAt !== null;
  return {
    id: row.id,
    author: { userId: row.authorUserId, name: comment.authorName },
    body: deleted ? null : row.body,
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt?.toISOString() ?? null,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    canEdit: flags.canEdit,
    canDelete: flags.canDelete,
  };
}
