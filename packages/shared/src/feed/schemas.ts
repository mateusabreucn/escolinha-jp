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
/** Matches the events convocation cap (`MAX_CONVOKED_ATHLETES`). */
export const POST_MAX_TARGETS = 500;
/** Defensive payload cap; the 2–10 poll option rule lives in `postProblem` so it answers `invalid_poll_options`. */
const POLL_OPTIONS_PAYLOAD_MAX = 50;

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
  .max(POST_MAX_TARGETS, `Escolha no máximo ${POST_MAX_TARGETS} destinos.`)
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

/**
 * Shape and per-label limit for poll options (1–100 chars, order kept). The 2–10 option count rule
 * lives in `postProblem` so a poll with 1 or 11 options reaches the service and answers
 * `invalid_poll_options` instead of `validation_failed`.
 */
export const pollOptionsSchema = z
  .array(requiredText(POLL_OPTION_LABEL_MAX_LENGTH))
  .max(POLL_OPTIONS_PAYLOAD_MAX);

/**
 * The body of `POST /posts` (M8-D1, D2, D7, D11). Checks shape and field limits only; rules with
 * their own M8 error codes live in `postProblem` (and role rules in permission policies). Carries
 * no per-post image-authorization field (Mateus 2026-12-09).
 */
export const postCreateSchema = z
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
        message: feedErrorLabels.body_required,
      });
    }

    if (data.type !== 'poll') {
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
    }
  });
export type PostCreate = z.output<typeof postCreateSchema>;
export type PostCreateInput = z.input<typeof postCreateSchema>;

/**
 * The body of `PATCH /posts/:id` (M8-D4). Post type cannot change after creation. Only changed
 * fields are sent; no defaults sneak in. Coded rules are checked on the merged row via
 * `postProblem`.
 */
export const postUpdateSchema = z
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
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo.' });
export type PostUpdate = z.output<typeof postUpdateSchema>;

export type PostProblemCode =
  | 'public_poll_not_allowed'
  | 'public_requires_everyone'
  | 'body_required'
  | 'invalid_poll_options'
  | 'poll_closes_in_past';

export interface PostProblemInput {
  type: PostType;
  body?: string | null;
  targets: readonly PostTarget[];
  isPublic: boolean;
  pollOptions?: readonly string[];
  /**
   * The closing date set by this request (`undefined` when an edit leaves `pollClosesAt`
   * unchanged, or `null` when clearing it). Only checked against `now` when set, so an already
   * closed poll can still be edited without changing its closing date.
   */
  newPollClosesAt?: Date | string | null;
}

/**
 * Post rules with their own M8 error codes; an edit applies them to the merged row (M8-D1, D7,
 * D11).
 */
export function postProblem(post: PostProblemInput, now: Date): PostProblemCode | null {
  if (post.isPublic && post.type === 'poll') return 'public_poll_not_allowed';
  if (post.isPublic && !isEveryoneOnly(post.targets)) return 'public_requires_everyone';
  if (post.type !== 'poll' && (!post.body || post.body.trim().length === 0)) {
    return 'body_required';
  }
  if (post.type === 'poll') {
    if (
      !post.pollOptions ||
      post.pollOptions.length < POLL_MIN_OPTIONS ||
      post.pollOptions.length > POLL_MAX_OPTIONS
    ) {
      return 'invalid_poll_options';
    }
    if (post.newPollClosesAt != null) {
      const closesMs =
        post.newPollClosesAt instanceof Date
          ? post.newPollClosesAt.getTime()
          : Date.parse(post.newPollClosesAt);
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
