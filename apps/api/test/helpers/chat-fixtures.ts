import { randomUUID } from 'node:crypto';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { expect } from 'vitest';
import type { Db } from '../../src/db/client.js';
import {
  chatMessages,
  trainingFeedbackComments,
  trainingFeedbacks,
} from '../../src/db/schema/index.js';
import { feedbackFixtures, type Caller } from './feedback-fixtures.js';

// Fixtures for the chat tests (DEV-351): the feedback fixtures plus rows with a chosen instant,
// written straight into the tables, and the JSON the routes answer.

/** Text that must never leave the answer it was written in. */
export const PAIN = {
  hasPain: true,
  painLocation: 'dor-no-joelho-direito',
  comment: 'texto-livre-da-resposta',
  mood: 'exhausted',
} as const;

export interface ItemJson {
  type: 'message' | 'training_assigned' | 'answer_sent' | 'training_comment';
  id: string;
  at: string;
  author?: { userId: string; name: string };
  body?: string | null;
  deletedAt?: string | null;
  clientId?: string | null;
  canDelete?: boolean;
  completed?: boolean;
  effort?: number | null;
  canComment?: boolean;
  assignment?: { id: string; date: string; title: string };
}

export interface TimelineJson {
  athlete: { id: string; fullName: string };
  canPost: boolean;
  items: ItemJson[];
  olderCursor: string | null;
  newerCursor: string;
  hasNewer: boolean;
}

export interface ConversationJson {
  athlete: { id: string; fullName: string };
  canPost: boolean;
  unreadCount: number;
  lastItem: ItemJson | null;
}

export interface ListJson {
  items: ConversationJson[];
  nextCursor: string | null;
}

export const LIST_URL = '/api/chat/conversations';
export const UNREAD_URL = '/api/chat/unread-count';
export const conversationUrl = (athleteId: string) => `${LIST_URL}/${athleteId}`;
export const messagesUrl = (athleteId: string) => `${conversationUrl(athleteId)}/messages`;
export const messageUrl = (athleteId: string, id: string) => `${messagesUrl(athleteId)}/${id}`;
export const readUrl = (athleteId: string) => `${conversationUrl(athleteId)}/read`;

export function chatFixtures(getDb: () => Db, getApp: () => FastifyInstance, prefix: string) {
  const f = feedbackFixtures(getDb, getApp, prefix);

  async function insertMessage(
    athleteId: string,
    author: Caller,
    at: string,
    values: { body?: string; id?: string } = {},
  ): Promise<string> {
    const [row] = await getDb()
      .insert(chatMessages)
      .values({
        ...(values.id ? { id: values.id } : {}),
        athleteId,
        authorUserId: author.userId,
        clientId: randomUUID(),
        body: values.body ?? 'Mensagem',
        createdAt: new Date(at),
      })
      .returning({ id: chatMessages.id });
    return row!.id;
  }

  async function insertAnswer(
    assignmentId: string,
    athleteId: string,
    at: string,
  ): Promise<string> {
    const [row] = await getDb()
      .insert(trainingFeedbacks)
      .values({
        assignmentId,
        athleteId,
        completed: true,
        rpe: 7,
        ...PAIN,
        createdAt: new Date(at),
      })
      .returning({ id: trainingFeedbacks.id });
    return row!.id;
  }

  async function insertComment(
    feedbackId: string,
    author: Caller,
    at: string,
    body = 'Comentário',
  ): Promise<string> {
    const [row] = await getDb()
      .insert(trainingFeedbackComments)
      .values({ feedbackId, authorUserId: author.userId, body, createdAt: new Date(at) })
      .returning({ id: trainingFeedbackComments.id });
    return row!.id;
  }

  async function timeline(athleteId: string, who: Caller, query = ''): Promise<TimelineJson> {
    const response = await f.call('GET', `${conversationUrl(athleteId)}${query}`, who);
    expect(response.statusCode).toBe(200);
    return response.json<TimelineJson>();
  }

  async function list(who: Caller, query = ''): Promise<ListJson> {
    const response = await f.call('GET', `${LIST_URL}${query}`, who);
    expect(response.statusCode).toBe(200);
    return response.json<ListJson>();
  }

  /** The caller's conversation with one athlete, wherever it is in the list. */
  async function conversation(who: Caller, athleteId: string): Promise<ConversationJson> {
    let cursor: string | null = null;
    do {
      const page: ListJson = await list(who, `?limit=50${cursor ? `&cursor=${cursor}` : ''}`);
      const found = page.items.find((entry) => entry.athlete.id === athleteId);
      if (found) return found;
      cursor = page.nextCursor;
    } while (cursor);
    throw new Error('conversation not listed');
  }

  async function unread(who: Caller): Promise<number> {
    const response = await f.call('GET', UNREAD_URL, who);
    expect(response.statusCode).toBe(200);
    return response.json<{ count: number }>().count;
  }

  type Reply = Promise<LightMyRequestResponse>;

  const send = (
    athleteId: string,
    who: Caller | null,
    body: string,
    clientId: string = randomUUID(),
  ): Reply => f.call('POST', messagesUrl(athleteId), who, { clientId, body });

  async function sent(athleteId: string, who: Caller, body: string): Promise<ItemJson> {
    const response = await send(athleteId, who, body);
    expect(response.statusCode).toBe(201);
    return response.json<ItemJson>();
  }

  const read = (athleteId: string, who: Caller | null, item: { type: string; id: string }): Reply =>
    f.call('PUT', readUrl(athleteId), who, { type: item.type, id: item.id });

  /**
   * An athlete in two groups, each with its own coach, both answered with pain data: the first
   * coach manages only the first assignment.
   */
  async function twoGroups() {
    const first = await f.scenario('2026-12-01');
    const { member, coach } = first;
    const otherCoach = await f.caller(['coach']);
    const otherGroupId = await f.createGroup(otherCoach);
    await f.addMember(otherGroupId, member.athleteId);
    const otherTraining = await f.createTraining(otherCoach);
    const otherAssignmentId = await f.insertAssignment(
      otherTraining.id,
      { groupId: otherGroupId },
      { date: '2026-12-01', createdBy: otherCoach.userId },
    );
    const answerId = await insertAnswer(
      first.assignmentId,
      member.athleteId,
      '2026-12-01T12:00:00Z',
    );
    const otherAnswerId = await insertAnswer(
      otherAssignmentId,
      member.athleteId,
      '2026-12-01T13:00:00Z',
    );
    return {
      ...first,
      coach,
      member,
      athleteId: member.athleteId,
      answerId,
      otherCoach,
      otherGroupId,
      otherAssignmentId,
      otherAnswerId,
    };
  }

  return {
    ...f,
    insertMessage,
    insertAnswer,
    insertComment,
    timeline,
    list,
    conversation,
    unread,
    send,
    sent,
    read,
    twoGroups,
  };
}
