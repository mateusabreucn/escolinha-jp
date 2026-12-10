import { z } from 'zod';
import { optionalText, requiredText } from '../trainings/content.js';
import type { PostTarget } from './audience.js';
import { POST_TARGET_ROLES, POST_TYPES, feedErrorLabels, type PostType } from './labels.js';
import { POLL_MAX_OPTIONS, POLL_MIN_OPTIONS, isEveryoneOnly } from './rules.js';

export const POST_TITLE_MAX_LENGTH = 120;
export const POST_BODY_MAX_LENGTH = 5000;
export const POST_IMAGE_CAPTION_MAX_LENGTH = 200;
export const POST_COMMENT_MAX_LENGTH = 2000;
export const POLL_OPTION_LABEL_MAX_LENGTH = 100;
export const POST_MAX_TARGETS = 100;

const instant = z.iso.datetime({ offset: true });

export const postTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('everyone') }),
  z.object({ kind: z.literal('role'), role: z.enum(POST_TARGET_ROLES) }),
  z.object({ kind: z.literal('group'), groupId: z.uuid() }),
  z.object({ kind: z.literal('athlete'), athleteId: z.uuid() }),
]);

function targetKey(target: PostTarget): string {
  switch (target.kind) {
    case 'everyone':
      return 'everyone';
    case 'role':
      return `role:${target.role}`;
    case 'group':
      return `group:${target.groupId}`;
    case 'athlete':
      return `athlete:${target.athleteId}`;
  }
}

/** At least one target; `everyone` cannot be combined with any other target; no duplicates (M8-D2). */
export const postTargetsSchema = z
  .array(postTargetSchema)
  .min(1, 'Escolha ao menos um destino.')
  .max(POST_MAX_TARGETS)
  .superRefine((targets, ctx) => {
    if (targets.some((t) => t.kind === 'everyone') && targets.length > 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'O destino "Todos" não pode ser combinado com outros destinos.',
      });
    }
    const seen = new Set<string>();
    for (const target of targets) {
      const key = targetKey(target);
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Os destinos não podem se repetir.',
        });
        break;
      }
      seen.add(key);
    }
  });

/** Poll options: 2 to 10 trimmed labels of 1 to 100 characters, order preserved (M8-D11). */
export const pollOptionsSchema = z
  .array(requiredText(POLL_OPTION_LABEL_MAX_LENGTH))
  .min(POLL_MIN_OPTIONS, feedErrorLabels.invalid_poll_options)
  .max(POLL_MAX_OPTIONS, feedErrorLabels.invalid_poll_options);

/**
 * Factory for the `POST /posts` body schema (M8-D1, D2, D7, D11). Takes a clock so tests never
 * depend on the wall clock. Carries no per-post image-authorization field (Mateus 2026-12-09).
 */
export function createPostCreateSchema(now: () => Date = () => new Date()) {
  return z
    .object({
      type: z.enum(POST_TYPES),
      title: requiredText(POST_TITLE_MAX_LENGTH),
      body: optionalText(POST_BODY_MAX_LENGTH),
      targets: postTargetsSchema,
      important: z.boolean().default(false),
      pinned: z.boolean().default(false),
      isPublic: z.boolean().default(false),
      commentsOpen: z.boolean().default(true),
      pollOptions: pollOptionsSchema.optional(),
      pollMultiple: z.boolean().optional(),
      pollClosesAt: instant.nullish(),
    })
    .superRefine((data, ctx) => {
      if (data.type !== 'poll' && !data.body) {
        ctx.addIssue({
          code: 'custom',
          path: ['body'],
          message: 'Escreva o texto da publicação.',
        });
      }

      if (data.type === 'poll') {
        if (!data.pollOptions) {
          ctx.addIssue({
            code: 'custom',
            path: ['pollOptions'],
            message: feedErrorLabels.invalid_poll_options,
          });
        }
        if (data.isPublic) {
          ctx.addIssue({
            code: 'custom',
            path: ['isPublic'],
            message: feedErrorLabels.public_poll_not_allowed,
          });
        }
        if (data.pollClosesAt != null && Date.parse(data.pollClosesAt) <= now().getTime()) {
          ctx.addIssue({
            code: 'custom',
            path: ['pollClosesAt'],
            message: feedErrorLabels.poll_closes_in_past,
          });
        }
      } else {
        if (data.pollOptions !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: ['pollOptions'],
            message: 'Apenas enquetes têm opções.',
          });
        }
        if (data.pollMultiple !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: ['pollMultiple'],
            message: 'Apenas enquetes definem múltipla escolha.',
          });
        }
        if (data.pollClosesAt != null) {
          ctx.addIssue({
            code: 'custom',
            path: ['pollClosesAt'],
            message: 'Apenas enquetes têm data de encerramento.',
          });
        }
        if (data.isPublic && !isEveryoneOnly(data.targets)) {
          ctx.addIssue({
            code: 'custom',
            path: ['isPublic'],
            message: feedErrorLabels.public_requires_everyone,
          });
        }
      }
    });
}

/** The schema the API and panel use: reads the clock at each parse. */
export const postCreateSchema = createPostCreateSchema(() => new Date());
export type PostCreate = z.output<typeof postCreateSchema>;
export type PostCreateInput = z.input<typeof postCreateSchema>;

/**
 * Factory for the `PATCH /posts/:id` body schema (M8-D4). Post type cannot change after creation.
 * Only changed fields are sent; no defaults sneak in.
 */
export function createPostUpdateSchema(now: () => Date = () => new Date()) {
  return z
    .object({
      title: requiredText(POST_TITLE_MAX_LENGTH).optional(),
      body: optionalText(POST_BODY_MAX_LENGTH),
      targets: postTargetsSchema.optional(),
      important: z.boolean().optional(),
      pinned: z.boolean().optional(),
      isPublic: z.boolean().optional(),
      commentsOpen: z.boolean().optional(),
      pollOptions: pollOptionsSchema.optional(),
      pollMultiple: z.boolean().optional(),
      pollClosesAt: instant.nullish(),
    })
    .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo.' })
    .superRefine((data, ctx) => {
      if (data.isPublic === true && data.targets !== undefined && !isEveryoneOnly(data.targets)) {
        ctx.addIssue({
          code: 'custom',
          path: ['isPublic'],
          message: feedErrorLabels.public_requires_everyone,
        });
      }
      if (data.pollClosesAt != null && Date.parse(data.pollClosesAt) <= now().getTime()) {
        ctx.addIssue({
          code: 'custom',
          path: ['pollClosesAt'],
          message: feedErrorLabels.poll_closes_in_past,
        });
      }
    });
}

export const postUpdateSchema = createPostUpdateSchema(() => new Date());
export type PostUpdate = z.output<typeof postUpdateSchema>;

export type PostProblemCode =
  | 'public_poll_not_allowed'
  | 'public_requires_everyone'
  | 'invalid_poll_options'
  | 'poll_closes_in_past';

/**
 * Post rules with their own M8 error codes; an edit applies them to the merged row (M8-D7, D11).
 */
export function postProblem(
  post: {
    type: PostType;
    targets: readonly PostTarget[];
    isPublic: boolean;
    pollOptions?: readonly string[];
    pollClosesAt?: Date | string | null;
  },
  now: Date,
): PostProblemCode | null {
  if (post.isPublic && post.type === 'poll') return 'public_poll_not_allowed';
  if (post.isPublic && !isEveryoneOnly(post.targets)) return 'public_requires_everyone';
  if (post.type === 'poll') {
    if (
      post.pollOptions !== undefined &&
      (post.pollOptions.length < POLL_MIN_OPTIONS || post.pollOptions.length > POLL_MAX_OPTIONS)
    ) {
      return 'invalid_poll_options';
    }
    if (post.pollClosesAt != null) {
      const closesMs =
        post.pollClosesAt instanceof Date
          ? post.pollClosesAt.getTime()
          : Date.parse(post.pollClosesAt);
      if (closesMs <= now.getTime()) return 'poll_closes_in_past';
    }
  }
  return null;
}

/** The body of `POST /posts/:id/comments` and `PATCH /posts/:id/comments/:commentId` (M8-D10). */
export const postCommentBodySchema = z.object({
  body: requiredText(POST_COMMENT_MAX_LENGTH),
});
export type PostCommentBody = z.infer<typeof postCommentBodySchema>;

/** The body of `PUT /posts/:id/vote` (M8-D11): 1 to 10 distinct option UUIDs. */
export const pollVoteBodySchema = z.object({
  optionIds: z
    .array(z.uuid())
    .min(1, feedErrorLabels.invalid_vote)
    .max(POLL_MAX_OPTIONS, feedErrorLabels.invalid_vote)
    .refine(
      (ids) => new Set(ids).size === ids.length,
      'As opções selecionadas não podem se repetir.',
    ),
});
export type PollVoteBody = z.infer<typeof pollVoteBodySchema>;
