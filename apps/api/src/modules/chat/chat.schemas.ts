import { CHAT_ITEM_TYPES } from '@escolinha/shared';
import { z } from 'zod';
import { conversationCursorParam, positionParam } from './chat.cursors.js';

// Requests. The body of a message is the shared `chatMessageBodySchema`.

export const chatAthleteParamsSchema = z.object({ athleteId: z.uuid() });
export const chatMessageParamsSchema = chatAthleteParamsSchema.extend({ messageId: z.uuid() });

export const chatListQuerySchema = z.object({
  /** Part of the athlete's name. Postgres text cannot hold a null character. */
  search: z
    .string()
    .trim()
    .max(100)
    .refine((text) => !text.includes('\u0000'), 'null character')
    .optional(),
  cursor: conversationCursorParam.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type ChatListQuery = z.infer<typeof chatListQuerySchema>;

export const chatTimelineQuerySchema = z
  .object({
    before: positionParam.optional().describe('An olderCursor: the items before it'),
    after: positionParam.optional().describe('A newerCursor: the items after it'),
    limit: z.coerce.number().int().min(1).max(100).default(30),
  })
  .refine((query) => query.before === undefined || query.after === undefined, {
    message: 'before and after cannot be combined',
  });
export type ChatTimelineQuery = z.infer<typeof chatTimelineQuerySchema>;

/** The item the conversation was read up to, as the timeline named it. */
export const chatReadBodySchema = z.object({ type: z.enum(CHAT_ITEM_TYPES), id: z.uuid() });
export type ChatReadBody = z.infer<typeof chatReadBodySchema>;

// Responses. Every item has `type`, `id` and `at`; `(type, id)` is its key.

const base = { id: z.uuid(), at: z.iso.datetime() };
const authorSchema = z.object({ userId: z.uuid(), name: z.string() });

/** What opens the training an item is about: the assignment, its date and the training's title. */
const assignmentReferenceSchema = z
  .object({ id: z.uuid(), date: z.iso.date(), title: z.string() })
  .meta({ id: 'ChatAssignmentReference' });

/**
 * A free message. A deleted one keeps its place and author, with `deletedAt` set and `body` null.
 * `clientId` is given back to its author only, to match a message still being sent.
 */
export const chatMessageItemSchema = z
  .object({
    type: z.literal('message'),
    ...base,
    author: authorSchema,
    body: z.string().nullable(),
    deletedAt: z.iso.datetime().nullable(),
    clientId: z.uuid().nullable(),
    canDelete: z.boolean(),
  })
  .meta({ id: 'ChatMessageItem' });

/** `at` is when the training was assigned; `assignment.date` is its day. `id` is the assignment. */
const trainingAssignedItemSchema = z
  .object({ type: z.literal('training_assigned'), ...base, assignment: assignmentReferenceSchema })
  .meta({ id: 'ChatTrainingAssignedItem' });

/**
 * An answer: whether the training was done, the effort (1 to 10) and what opens it. Nothing else
 * of the answer is ever here: pain, mood and free text stay behind `feedback.read`, on its own
 * route. `canComment`: the caller may reply with the training comment route.
 */
const answerSentItemSchema = z
  .object({
    type: z.literal('answer_sent'),
    ...base,
    assignment: assignmentReferenceSchema,
    completed: z.boolean(),
    effort: z.number().int().nullable(),
    canComment: z.boolean(),
  })
  .meta({ id: 'ChatAnswerSentItem' });

/** A comment under an answer, written and changed only by the training comment routes. */
const trainingCommentItemSchema = z
  .object({
    type: z.literal('training_comment'),
    ...base,
    assignment: assignmentReferenceSchema,
    author: authorSchema,
    body: z.string().nullable(),
    editedAt: z.iso.datetime().nullable(),
    deletedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'ChatTrainingCommentItem' });

export const chatItemSchema = z
  .discriminatedUnion('type', [
    chatMessageItemSchema,
    trainingAssignedItemSchema,
    answerSentItemSchema,
    trainingCommentItemSchema,
  ])
  .meta({ id: 'ChatItem' });
export type ChatItem = z.infer<typeof chatItemSchema>;
export type ChatMessageItem = z.infer<typeof chatMessageItemSchema>;

const conversationAthleteSchema = z.object({ id: z.uuid(), fullName: z.string() });
/** False only for a guardian while the athlete has an active login: they read, not write. */
const canPost = z.boolean();

export const chatConversationListSchema = z
  .object({
    items: z.array(
      z.object({
        athlete: conversationAthleteSchema,
        canPost,
        /** Messages and training comments by others the caller has not read. */
        unreadCount: z.number().int(),
        /** The newest item the caller may read, or null when there is none yet. */
        lastItem: chatItemSchema.nullable(),
      }),
    ),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'ChatConversationList' });
export type ChatConversationList = z.infer<typeof chatConversationListSchema>;

export const chatTimelineSchema = z
  .object({
    athlete: conversationAthleteSchema,
    canPost,
    /** Oldest first, whatever the direction of the page. */
    items: z.array(chatItemSchema),
    /** Pass as `before` for older items. Null when there are none, and on a page asked with `after`. */
    olderCursor: z.string().nullable(),
    /**
     * Pass as `after` to ask for what is new. It stays a few seconds behind the present, so a poll
     * may return an item again (same `type` and `id`): replace it, never append it twice.
     */
    newerCursor: z.string(),
    /** More items wait after this page: ask again with `newerCursor` at once. */
    hasNewer: z.boolean(),
  })
  .meta({ id: 'ChatTimeline' });
export type ChatTimeline = z.infer<typeof chatTimelineSchema>;

export const chatUnreadCountSchema = z
  .object({ count: z.number().int() })
  .meta({ id: 'ChatUnreadCount' });
