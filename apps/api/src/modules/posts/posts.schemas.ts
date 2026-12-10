import {
  POST_IMAGE_CAPTION_MAX_LENGTH,
  POST_MAX_IMAGES,
  POST_TARGET_ROLES,
  POST_TYPES,
  postCreateSchema,
  postUpdateSchema,
} from '@escolinha/shared';
import { z } from 'zod';

const instant = z.iso.datetime();

export const postIdParamsSchema = z.object({ id: z.uuid() });
export const postImageParamsSchema = z.object({ id: z.uuid(), fileId: z.uuid() });

export const postListQuerySchema = z.object({
  cursor: z.string().max(500).optional(),
  type: z.enum(POST_TYPES).optional(),
});

export const createPostBodySchema = postCreateSchema;
export const updatePostBodySchema = postUpdateSchema;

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

export const postPollOptionSchema = z
  .object({
    id: z.uuid(),
    position: z.number().int(),
    label: z.string(),
  })
  .meta({ id: 'PostPollOption' });

export const postPollDetailSchema = z
  .object({
    multiple: z.boolean(),
    closesAt: instant.nullable(),
    closedAt: instant.nullable(),
    isOpen: z.boolean(),
    hasVotes: z.boolean(),
    options: z.array(postPollOptionSchema),
  })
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

export type PostListQuery = z.infer<typeof postListQuerySchema>;
export type PostTargetDetail = z.infer<typeof postTargetDetailSchema>;
export type PostImageItem = z.infer<typeof postImageItemSchema>;
export type PostDetail = z.infer<typeof postDetailSchema>;
export type PostListItem = z.infer<typeof postListItemSchema>;
export type PostListResponse = z.infer<typeof postListResponseSchema>;
export type PostTargetsResponse = z.infer<typeof postTargetsResponseSchema>;
export type PostUnreadCountResponse = z.infer<typeof postUnreadCountResponseSchema>;
export type PostHighlightsResponse = z.infer<typeof postHighlightsResponseSchema>;
