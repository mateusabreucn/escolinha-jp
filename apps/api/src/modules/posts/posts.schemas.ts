import {
  POST_IMAGE_CAPTION_MAX_LENGTH,
  POST_MAX_IMAGES,
  POST_TARGET_ROLES,
  POST_TYPES,
  pollVoteBodySchema,
  postCommentBodySchema,
  postCreateSchema,
  postUpdateSchema,
} from '@escolinha/shared';
import { z } from 'zod';

const instant = z.iso.datetime();

export const postIdParamsSchema = z.object({ id: z.uuid() });
export const postImageParamsSchema = z.object({ id: z.uuid(), fileId: z.uuid() });
export const postCommentParamsSchema = z.object({ id: z.uuid(), commentId: z.uuid() });

export const postListQuerySchema = z.object({
  cursor: z.string().max(500).optional(),
  type: z.enum(POST_TYPES).optional(),
});

export const postCommentsListQuerySchema = z.object({
  cursor: z.string().max(500).optional(),
});

export const createPostBodySchema = postCreateSchema;
export const updatePostBodySchema = postUpdateSchema;
export { pollVoteBodySchema, postCommentBodySchema };

export const postAuthorSchema = z
  .object({
    userId: z.uuid(),
    name: z.string(),
  })
  .meta({ id: 'PostAuthor' });

export const postTargetDetailSchema = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('everyone') }),
    z.object({ kind: z.literal('role'), role: z.enum(POST_TARGET_ROLES) }),
    z.object({ kind: z.literal('group'), groupId: z.uuid(), name: z.string() }),
    z.object({ kind: z.literal('athlete'), athleteId: z.uuid(), name: z.string() }),
  ])
  .meta({ id: 'PostTargetDetail' });

export const postImageItemSchema = z
  .object({
    fileId: z.uuid(),
    position: z.number().int(),
    caption: z.string().nullable(),
  })
  .meta({ id: 'PostImageItem' });

export const postPollVoterSchema = z
  .object({
    userId: z.uuid(),
    name: z.string(),
  })
  .meta({ id: 'PostPollVoter' });

export const postPollOptionFullSchema = z
  .object({
    id: z.uuid(),
    position: z.number().int(),
    label: z.string(),
    voteCount: z.number().int(),
    voters: z.array(postPollVoterSchema),
  })
  .meta({ id: 'PostPollOptionFull' });

export const postPollOptionReaderSchema = z
  .object({
    id: z.uuid(),
    position: z.number().int(),
    label: z.string(),
    /** Null when the caller cannot see results yet (non-voter on an open poll). */
    voteCount: z.number().int().nullable(),
  })
  .meta({ id: 'PostPollOptionReader' });

const pollCommonFields = {
  multiple: z.boolean(),
  closesAt: instant.nullable(),
  closedAt: instant.nullable(),
  isOpen: z.boolean(),
  hasVotes: z.boolean(),
  myOptionIds: z.array(z.uuid()),
  canVote: z.boolean(),
  canClose: z.boolean(),
};

/** Staff (management, admin) and the poll's coach author: always includes counts and voter names. */
export const postPollFullViewSchema = z
  .object({
    view: z.literal('full'),
    ...pollCommonFields,
    totalVoters: z.number().int(),
    options: z.array(postPollOptionFullSchema),
  })
  .meta({ id: 'PostPollFullView' });

/** Family members and non-author coaches: never carries voter names (schema-level allowlist). */
export const postPollReaderViewSchema = z
  .object({
    view: z.literal('reader'),
    ...pollCommonFields,
    /** Null when the caller cannot see results yet (non-voter on an open poll). */
    totalVoters: z.number().int().nullable(),
    options: z.array(postPollOptionReaderSchema),
  })
  .meta({ id: 'PostPollReaderView' });

export const postPollDetailSchema = z
  .discriminatedUnion('view', [postPollFullViewSchema, postPollReaderViewSchema])
  .meta({ id: 'PostPollDetail' });

export const postDetailSchema = z
  .object({
    id: z.uuid(),
    type: z.enum(POST_TYPES),
    title: z.string(),
    body: z.string().nullable(),
    author: postAuthorSchema,
    important: z.boolean(),
    pinnedAt: instant.nullable(),
    isPublic: z.boolean(),
    commentsOpen: z.boolean(),
    editedAt: instant.nullable(),
    createdAt: instant,
    /** Included for staff and the post's author; null for every other reader. */
    targets: z.array(postTargetDetailSchema).nullable(),
    images: z.array(postImageItemSchema),
    likeCount: z.number().int(),
    liked: z.boolean(),
    commentCount: z.number().int(),
    poll: postPollDetailSchema.nullable(),
    canEdit: z.boolean(),
    canDelete: z.boolean(),
    canPin: z.boolean(),
    canManageComments: z.boolean(),
  })
  .meta({ id: 'PostDetail' });

export const postListItemSchema = z
  .object({
    id: z.uuid(),
    type: z.enum(POST_TYPES),
    title: z.string(),
    body: z.string().nullable(),
    author: postAuthorSchema,
    important: z.boolean(),
    pinnedAt: instant.nullable(),
    isPublic: z.boolean(),
    commentsOpen: z.boolean(),
    editedAt: instant.nullable(),
    createdAt: instant,
    firstImage: z
      .object({
        fileId: z.uuid(),
        caption: z.string().nullable(),
      })
      .nullable(),
    likeCount: z.number().int(),
    liked: z.boolean(),
    commentCount: z.number().int(),
    /** True/false for polls, null for other post types. */
    pollOpen: z.boolean().nullable(),
  })
  .meta({ id: 'PostListItem' });

export const postListResponseSchema = z
  .object({
    items: z.array(postListItemSchema),
    nextCursor: z.string().nullable(),
    /** The caller's `feed_reads.seen_at` before this call, or null if never (M8-D12). */
    seenAt: instant.nullable(),
  })
  .meta({ id: 'PostListResponse' });

export const postTargetsResponseSchema = z
  .object({
    groups: z.array(z.object({ id: z.uuid(), name: z.string() })),
    athletes: z.array(z.object({ id: z.uuid(), name: z.string() })),
  })
  .meta({ id: 'PostTargetsResponse' });

export const postUnreadCountResponseSchema = z
  .object({
    count: z.number().int().nonnegative(),
  })
  .meta({ id: 'PostUnreadCountResponse' });

export const postHighlightsResponseSchema = z
  .object({
    items: z.array(postListItemSchema),
  })
  .meta({ id: 'PostHighlightsResponse' });

/** Documents the multipart body of `PUT /posts/:id/images`; the handler reads the parts itself. */
export const uploadPostImageBodySchema = z.object({
  file: z.file().describe('JPEG, PNG or WEBP, at most 5 MB; the type is detected from the content'),
  caption: z
    .string()
    .max(POST_IMAGE_CAPTION_MAX_LENGTH)
    .optional()
    .describe('Optional image caption, at most 200 characters'),
  position: z.coerce
    .number()
    .int()
    .min(0)
    .max(POST_MAX_IMAGES - 1)
    .optional()
    .describe('Optional 0-based position; defaults to the end of the post image list'),
});

export const postImageContentSchema = z.file().describe('The post image, served inline');

export const postCommentSchema = z
  .object({
    id: z.uuid(),
    author: postAuthorSchema,
    /** Null when the comment has been soft-deleted (M8-D10). */
    body: z.string().nullable(),
    createdAt: instant,
    editedAt: instant.nullable(),
    deletedAt: instant.nullable(),
    canEdit: z.boolean(),
    canDelete: z.boolean(),
  })
  .meta({ id: 'PostComment' });

export const postCommentsListResponseSchema = z
  .object({
    items: z.array(postCommentSchema),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'PostCommentsListResponse' });

export type PostListQuery = z.infer<typeof postListQuerySchema>;
export type PostCommentsListQuery = z.infer<typeof postCommentsListQuerySchema>;
export type PostTargetDetail = z.infer<typeof postTargetDetailSchema>;
export type PostImageItem = z.infer<typeof postImageItemSchema>;
export type PostPollVoter = z.infer<typeof postPollVoterSchema>;
export type PostPollDetail = z.infer<typeof postPollDetailSchema>;
export type PostDetail = z.infer<typeof postDetailSchema>;
export type PostListItem = z.infer<typeof postListItemSchema>;
export type PostListResponse = z.infer<typeof postListResponseSchema>;
export type PostTargetsResponse = z.infer<typeof postTargetsResponseSchema>;
export type PostUnreadCountResponse = z.infer<typeof postUnreadCountResponseSchema>;
export type PostHighlightsResponse = z.infer<typeof postHighlightsResponseSchema>;
export type PostComment = z.infer<typeof postCommentSchema>;
export type PostCommentsListResponse = z.infer<typeof postCommentsListResponseSchema>;
