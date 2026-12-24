import rateLimit from '@fastify/rate-limit';
import { chatMessageBodySchema } from '@escolinha/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema, rateLimited } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import {
  chatAthleteParamsSchema,
  chatConversationListSchema,
  chatListQuerySchema,
  chatMessageItemSchema,
  chatMessageParamsSchema,
  chatReadBodySchema,
  chatTimelineQuerySchema,
  chatTimelineSchema,
  chatUnreadCountSchema,
} from './chat.schemas.js';
import {
  deleteMessage,
  getTimeline,
  listConversations,
  markConversationRead,
  sendMessage,
  unreadCount,
  type ChatDeps,
} from './chat.service.js';

export interface ChatRoutesOptions {
  db: Db;
  now: () => Date;
}

const tags = ['chat'];
const noContent = z.undefined().describe('No content');
const errors = { 400: errorResponseSchema, 401: errorResponseSchema, 404: errorResponseSchema };

/**
 * Messages one person sends, whatever address they send from: a gym full of phones shares one.
 * Counted before the session is required, so an anonymous request is counted on its IP and then
 * answers 401.
 */
const SEND_PER_USER = {
  max: 30,
  timeWindow: 60_000,
  keyGenerator: (request: FastifyRequest) => request.actor?.userId ?? request.ip,
};

/**
 * The conversation of each athlete (DEV-351): list, timeline, unread count, read marker, send and
 * delete. Every route needs a session; the service checks `can()` on the loaded athlete, and
 * someone outside the conversation gets the 404 of an athlete that does not exist. Clients poll
 * (`after`); nothing is pushed.
 */
export const chatRoutes: FastifyPluginAsyncZod<ChatRoutesOptions> = async (app, { db, now }) => {
  const deps: ChatDeps = { db, now };
  // In memory, as in the auth module: the API runs as one instance.
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () =>
      rateLimited(
        'rate_limited',
        'Você enviou muitas mensagens em pouco tempo. Aguarde um minuto e tente novamente.',
      ),
  });

  app.get(
    '/chat/conversations',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'My conversations, most recent first, with the last item and the unread count',
        querystring: chatListQuerySchema,
        response: {
          200: chatConversationListSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
        },
      },
    },
    async (request, reply) =>
      reply.code(200).send(await listConversations(deps, sessionOf(request).actor, request.query)),
  );

  app.get(
    '/chat/unread-count',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Unread messages and training comments in all my conversations',
        response: { 200: chatUnreadCountSchema, 401: errorResponseSchema },
      },
    },
    async (request, reply) =>
      reply.code(200).send(await unreadCount(deps, sessionOf(request).actor)),
  );

  app.get(
    '/chat/conversations/:athleteId',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "One athlete's timeline: messages, trainings, answers and training comments",
        params: chatAthleteParamsSchema,
        querystring: chatTimelineQuerySchema,
        response: { 200: chatTimelineSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply
        .code(200)
        .send(await getTimeline(deps, actor, request.params.athleteId, request.query));
    },
  );

  app.put(
    '/chat/conversations/:athleteId/read',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Mark a conversation read up to one of its items, training comments included',
        params: chatAthleteParamsSchema,
        body: chatReadBodySchema,
        response: { 204: noContent, ...errors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await markConversationRead(deps, actor, request.params.athleteId, request.body);
      return reply.code(204).send();
    },
  );

  app.post(
    '/chat/conversations/:athleteId/messages',
    {
      onRequest: requireSession,
      config: { rateLimit: SEND_PER_USER },
      schema: {
        tags,
        summary: 'Send a message; the same clientId again answers the message already stored',
        params: chatAthleteParamsSchema,
        body: chatMessageBodySchema,
        // 403 chat_read_only: a guardian while the athlete has an active login.
        response: {
          201: chatMessageItemSchema,
          ...errors,
          403: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply
        .code(201)
        .send(await sendMessage(deps, actor, request.params.athleteId, request.body));
    },
  );

  app.delete(
    '/chat/conversations/:athleteId/messages/:messageId',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Delete a message (yours, or any for admin and management)',
        params: chatMessageParamsSchema,
        // 403: message_not_author. 409: message_deleted.
        response: {
          204: noContent,
          ...errors,
          403: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { athleteId, messageId } = request.params;
      await deleteMessage(deps, actor, athleteId, messageId, { ip: request.ip });
      return reply.code(204).send();
    },
  );
};
