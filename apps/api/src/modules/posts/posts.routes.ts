import {
  validatorCompiler as zodValidator,
  type FastifyPluginAsyncZod,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import { NOOP_SITE_REVALIDATOR, type SiteRevalidator } from '../site/revalidate.js';
import { getUnreadCount, listHighlights, markFeedSeen } from './feed-reads.service.js';
import { castPollVote, closePollAs, withdrawPollVote } from './poll-votes.service.js';
import {
  createPostCommentAs,
  deletePostCommentAs,
  listPostCommentsAs,
  setPostLike,
  updatePostCommentAs,
} from './post-comments.service.js';
import {
  postImageFileId,
  removePostImage,
  uploadPostImage,
  type PostImagesDeps,
} from './post-images.service.js';
import { MAX_CONCURRENT_POST_IMAGE_UPLOADS, readPostImage } from './post-images.upload.js';
import {
  createPostBodySchema,
  pollVoteBodySchema,
  postCommentBodySchema,
  postCommentParamsSchema,
  postCommentSchema,
  postCommentsListQuerySchema,
  postCommentsListResponseSchema,
  postDetailSchema,
  postHighlightsResponseSchema,
  postIdParamsSchema,
  postImageContentSchema,
  postImageItemSchema,
  postImageParamsSchema,
  postListQuerySchema,
  postListResponseSchema,
  postPollDetailSchema,
  postTargetsResponseSchema,
  postUnreadCountResponseSchema,
  updatePostBodySchema,
  uploadPostImageBodySchema,
} from './posts.schemas.js';
import {
  createPost,
  deletePostAs,
  getPost,
  listPosts,
  listPostTargets,
  setPostCommentsOpen,
  setPostPin,
  updatePostAs,
  type PostsDeps,
} from './posts.service.js';

export interface PostsRoutesOptions {
  db: Db;
  now: () => Date;
  siteRevalidator?: SiteRevalidator;
}

const tags = ['posts'];

const onePostErrors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
};

/**
 * Mural posts (M8 spec §5, M8-D1..D4, D8, D12, D15, D24). Every route needs a session; the
 * service enforces audience through `postReachesSql` + `can()`. Outside the audience answers 404.
 */
export const postsRoutes: FastifyPluginAsyncZod<PostsRoutesOptions> = (
  app,
  { db, now, siteRevalidator = NOOP_SITE_REVALIDATOR },
) => {
  const deps: PostsDeps = { db, now, files: app.files, log: app.log, siteRevalidator };
  const imageDeps: PostImagesDeps = {
    db,
    files: app.files,
    imageSlots: new SubmissionSlots(MAX_CONCURRENT_POST_IMAGE_UPLOADS),
    now,
    log: app.log,
    siteRevalidator,
  };

  app.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.get(
    '/posts',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "List the caller's Mural posts, pinned first, with cursor pagination and seenAt",
        querystring: postListQuerySchema,
        response: {
          200: postListResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listPosts(deps, actor, request.query));
    },
  );

  app.get(
    '/posts/targets',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'List the groups and athletes the caller may aim a post at',
        response: {
          200: postTargetsResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listPostTargets(deps, actor));
    },
  );

  app.get(
    '/posts/unread-count',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Count unread Mural posts for the caller',
        response: {
          200: postUnreadCountResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await getUnreadCount(deps, actor));
    },
  );

  app.post(
    '/posts/seen',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Mark the caller's Mural as seen now",
        response: {
          204: z.undefined().describe('No content'),
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await markFeedSeen(deps, actor);
      return reply.code(204).send();
    },
  );

  app.get(
    '/posts/highlights',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'List up to 3 pinned or important Mural posts from the last 30 days',
        response: {
          200: postHighlightsResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listHighlights(deps, actor));
    },
  );

  app.post(
    '/posts',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Create a Mural post',
        body: createPostBodySchema,
        // 400: validation_failed, public_requires_everyone, public_poll_not_allowed,
        // invalid_poll_options, poll_closes_in_past, group_not_found, athlete_not_found.
        // 403: forbidden, target_not_allowed, pin_not_allowed, public_not_allowed.
        // 409: too_many_pinned.
        response: {
          201: postDetailSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const created = await createPost(deps, actor, request.body, { ip: request.ip });
      return reply.code(201).send(created);
    },
  );

  app.get(
    '/posts/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Read one Mural post (404 outside the audience or when deleted)',
        params: postIdParamsSchema,
        response: {
          200: postDetailSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await getPost(deps, actor, request.params.id));
    },
  );

  app.patch(
    '/posts/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Edit a Mural post (type cannot change)',
        params: postIdParamsSchema,
        body: updatePostBodySchema,
        // 400: as create + body_required. 403: as create. 409: poll_options_locked, too_many_pinned.
        response: {
          200: postDetailSchema,
          ...onePostErrors,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { reloadActor } = sessionOf(request);
      const updated = await updatePostAs(deps, request.params.id, request.body, reloadActor, {
        ip: request.ip,
      });
      return reply.code(200).send(updated);
    },
  );

  app.delete(
    '/posts/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Soft-delete a Mural post',
        params: postIdParamsSchema,
        response: {
          204: z.undefined().describe('No content'),
          ...onePostErrors,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await deletePostAs(deps, actor, request.params.id, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  app.post(
    '/posts/:id/pin',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Pin a Mural post to the top (staff only, at most 3)',
        params: postIdParamsSchema,
        // 409: too_many_pinned.
        response: {
          200: postDetailSchema,
          ...onePostErrors,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const updated = await setPostPin(deps, actor, request.params.id, true, { ip: request.ip });
      return reply.code(200).send(updated);
    },
  );

  app.delete(
    '/posts/:id/pin',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Unpin a Mural post (staff only)',
        params: postIdParamsSchema,
        response: {
          200: postDetailSchema,
          ...onePostErrors,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const updated = await setPostPin(deps, actor, request.params.id, false, { ip: request.ip });
      return reply.code(200).send(updated);
    },
  );

  app.post(
    '/posts/:id/comments-open',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Open comments on a Mural post',
        params: postIdParamsSchema,
        response: {
          200: postDetailSchema,
          ...onePostErrors,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const updated = await setPostCommentsOpen(deps, actor, request.params.id, true, {
        ip: request.ip,
      });
      return reply.code(200).send(updated);
    },
  );

  app.delete(
    '/posts/:id/comments-open',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Close comments on a Mural post',
        params: postIdParamsSchema,
        response: {
          200: postDetailSchema,
          ...onePostErrors,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const updated = await setPostCommentsOpen(deps, actor, request.params.id, false, {
        ip: request.ip,
      });
      return reply.code(200).send(updated);
    },
  );

  app.put(
    '/posts/:id/images',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Upload an image to a Mural post (JPEG, PNG or WebP, up to 5 MB, max 6 per post)',
        consumes: ['multipart/form-data'],
        params: postIdParamsSchema,
        body: uploadPostImageBodySchema,
        // 400: invalid_image, validation_failed. 409: too_many_images.
        // 413: file_too_large (bytes or pixels). 415: file_type_not_allowed. 429: rate_limited.
        response: {
          201: postImageItemSchema,
          ...onePostErrors,
          409: errorResponseSchema,
          413: errorResponseSchema,
          415: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
      // The handler reads the multipart parts itself, after the permission check; the body schema
      // only documents them. Params are still validated by Zod.
      validatorCompiler: ({ httpPart, method, url }) =>
        httpPart === 'body'
          ? (data: unknown) => ({ value: data })
          : zodValidator({ schema: postIdParamsSchema, httpPart, method, url }),
    },
    async (request, reply) => {
      const { actor, reloadActor } = sessionOf(request);
      const created = await uploadPostImage(
        imageDeps,
        actor,
        request.params.id,
        () => readPostImage(request),
        reloadActor,
        { ip: request.ip },
      );
      return reply.code(201).send(created);
    },
  );

  app.delete(
    '/posts/:id/images/:fileId',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Unlink an image from a Mural post (keeps the stored file)',
        params: postImageParamsSchema,
        response: {
          204: z.undefined().describe('No content'),
          ...onePostErrors,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await removePostImage(imageDeps, actor, request.params.id, request.params.fileId, {
        ip: request.ip,
      });
      return reply.code(204).send();
    },
  );

  app.get(
    '/posts/:id/images/:fileId',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Stream a Mural post image (404 outside the audience or when deleted)',
        params: postImageParamsSchema,
        produces: ['image/jpeg', 'image/png', 'image/webp'],
        response: {
          200: postImageContentSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const fileId = await postImageFileId(
        imageDeps,
        actor,
        request.params.id,
        request.params.fileId,
      );
      return app.files.sendFile(reply, fileId);
    },
  );

  app.put(
    '/posts/:id/like',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Like a Mural post (idempotent; 404 outside the audience or when deleted)',
        params: postIdParamsSchema,
        response: {
          204: z.undefined().describe('No content'),
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await setPostLike(deps, actor, request.params.id, true);
      return reply.code(204).send();
    },
  );

  app.delete(
    '/posts/:id/like',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary:
          'Remove a like from a Mural post (idempotent; 404 outside the audience or when deleted)',
        params: postIdParamsSchema,
        response: {
          204: z.undefined().describe('No content'),
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await setPostLike(deps, actor, request.params.id, false);
      return reply.code(204).send();
    },
  );

  app.get(
    '/posts/:id/comments',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'List comments on a Mural post, oldest first, 50 per page',
        params: postIdParamsSchema,
        querystring: postCommentsListQuerySchema,
        response: {
          200: postCommentsListResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply
        .code(200)
        .send(await listPostCommentsAs(deps, actor, request.params.id, request.query));
    },
  );

  app.post(
    '/posts/:id/comments',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Add a comment to a Mural post',
        params: postIdParamsSchema,
        body: postCommentBodySchema,
        // 409: comments_closed.
        response: {
          201: postCommentSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const created = await createPostCommentAs(deps, actor, request.params.id, request.body);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    '/posts/:id/comments/:commentId',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Edit your own comment on a Mural post',
        params: postCommentParamsSchema,
        body: postCommentBodySchema,
        // 403: comment_not_author. 409: comment_deleted.
        response: {
          200: postCommentSchema,
          ...onePostErrors,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const updated = await updatePostCommentAs(
        deps,
        actor,
        request.params.id,
        request.params.commentId,
        request.body,
        { ip: request.ip },
      );
      return reply.code(200).send(updated);
    },
  );

  app.delete(
    '/posts/:id/comments/:commentId',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Soft-delete a comment on a Mural post (author or staff)',
        params: postCommentParamsSchema,
        // 403: comment_not_author. 409: comment_deleted.
        response: {
          200: postCommentSchema,
          ...onePostErrors,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const deleted = await deletePostCommentAs(
        deps,
        actor,
        request.params.id,
        request.params.commentId,
        { ip: request.ip },
      );
      return reply.code(200).send(deleted);
    },
  );

  app.put(
    '/posts/:id/vote',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Cast or replace the caller's vote set on an open poll",
        params: postIdParamsSchema,
        body: pollVoteBodySchema,
        // 400: invalid_vote, validation_failed. 403: vote_not_allowed. 409: poll_closed.
        response: {
          200: postPollDetailSchema,
          ...onePostErrors,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await castPollVote(deps, actor, request.params.id, request.body);
      return reply.code(200).send(result);
    },
  );

  app.delete(
    '/posts/:id/vote',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Withdraw the caller's vote set from an open poll (idempotent)",
        params: postIdParamsSchema,
        // 400: invalid_vote. 403: vote_not_allowed. 409: poll_closed.
        response: {
          200: postPollDetailSchema,
          ...onePostErrors,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await withdrawPollVote(deps, actor, request.params.id);
      return reply.code(200).send(result);
    },
  );

  app.post(
    '/posts/:id/close',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Close a poll immediately (author coach, management or admin)',
        params: postIdParamsSchema,
        response: {
          200: postDetailSchema,
          ...onePostErrors,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const closed = await closePollAs(deps, actor, request.params.id, { ip: request.ip });
      return reply.code(200).send(closed);
    },
  );

  return Promise.resolve();
};
