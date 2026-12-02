import type { z } from 'zod';
import type { FeedbackRow, ResultRow } from './assignments.repository.js';
import type { feedbackSchema } from './assignments.schemas.js';
import type { CommentRecord } from './feedback.repository.js';
import type { feedbackCommentSchema } from './feedback.schemas.js';

/** One answer as the athlete week and the answers list show it (M5-D14). */
export function feedbackView(
  feedback: FeedbackRow,
  results: readonly ResultRow[],
  locked: boolean,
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
    locked,
    updatedAt: feedback.updatedAt.toISOString(),
  };
}

/** One comment; a deleted one keeps its place in the thread without its body (M5-D23). */
export function commentView(comment: CommentRecord): z.input<typeof feedbackCommentSchema> {
  const { row } = comment;
  return {
    id: row.id,
    author: { userId: row.authorUserId, name: comment.authorName, role: comment.authorRole },
    body: row.deletedAt === null ? row.body : null,
    createdAt: row.createdAt.toISOString(),
    deletedAt: row.deletedAt?.toISOString() ?? null,
  };
}
