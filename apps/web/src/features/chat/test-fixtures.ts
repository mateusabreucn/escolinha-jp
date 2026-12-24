import type {
  ChatAnswerSentItem,
  ChatConversationList,
  ChatItem,
  ChatMessageItem,
  ChatTrainingAssignedItem,
  ChatTrainingCommentItem,
  CurrentUserWithContexts,
} from '@escolinha/api-client';
import { http, HttpResponse } from 'msw';
import {
  derivedUser,
  maria,
  MARIA_ID,
  PEDRO_ID,
  staffUser,
} from '@/features/my-area/test-fixtures';
import { errorBody } from '@/test/api-mocks';
import { server } from '@/test/msw-server';

export { MARIA_ID, PEDRO_ID };

/** Maria writes for herself; Caio coaches her; Gil is staff. */
export const mariaUser = derivedUser([maria]);
export const chatCoach: CurrentUserWithContexts = {
  ...derivedUser([]),
  id: 'user-coach',
  fullName: 'Caio Treinador',
  roles: ['coach'],
  coachId: 'coach-1',
  coachedAthleteCount: 2,
};
export const chatStaff = staffUser();

export const CAIO = { userId: chatCoach.id, name: 'Caio Treinador' };
export const MARIA = { userId: mariaUser.id, name: 'Maria Souza' };

export const ASSIGNMENT = {
  id: '30000000-0000-4000-8000-000000000001',
  date: '2026-12-02',
  title: 'Tiros de 100 m',
};

let sequence = 0;
const nextId = (group: string) =>
  `${group}000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`;

export function message(overrides: Partial<ChatMessageItem> = {}): ChatMessageItem {
  return {
    type: 'message',
    id: nextId('a1'),
    at: '2026-12-02T15:00:00.000Z',
    author: CAIO,
    body: 'Oi, tudo bem?',
    deletedAt: null,
    clientId: null,
    canDelete: false,
    ...overrides,
  };
}

export function assigned(
  overrides: Partial<ChatTrainingAssignedItem> = {},
): ChatTrainingAssignedItem {
  return {
    type: 'training_assigned',
    id: ASSIGNMENT.id,
    at: '2026-12-01T12:00:00.000Z',
    assignment: ASSIGNMENT,
    ...overrides,
  };
}

export function answered(overrides: Partial<ChatAnswerSentItem> = {}): ChatAnswerSentItem {
  return {
    type: 'answer_sent',
    id: nextId('b1'),
    at: '2026-12-02T22:30:00.000Z',
    assignment: ASSIGNMENT,
    completed: true,
    effort: 7,
    canComment: true,
    ...overrides,
  };
}

export function commented(
  overrides: Partial<ChatTrainingCommentItem> = {},
): ChatTrainingCommentItem {
  return {
    type: 'training_comment',
    id: nextId('c1'),
    at: '2026-12-02T23:00:00.000Z',
    assignment: ASSIGNMENT,
    author: CAIO,
    body: 'Boa saída no segundo tiro!',
    editedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

interface FakeConversation {
  athlete: { id: string; fullName: string };
  canPost: boolean;
  unread: number;
  items: ChatItem[];
}

export interface ChatCall {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
}

const place = (item: ChatItem) => `${item.at}|${item.id}`;

/**
 * An in-memory chat API behind MSW, with the rules the screen depends on: cursors, `hasNewer`, one
 * stored message per `clientId`, a marker that clears the count. `me` is who sends.
 */
export function fakeChatApi(me: { userId: string; name: string }) {
  const conversations: FakeConversation[] = [];
  const calls: ChatCall[] = [];
  const state = {
    /** How many items a page with `after` holds, to force `hasNewer`. */
    pageSizeAfter: 100,
    /** `newerCursor` stays this many items behind the last one, as the real one stays 10 s. */
    lag: 1,
    /** Answers the next POST instead of storing ('store-then-fail' stores and loses the answer). */
    nextSend: null as null | (() => Response) | 'store-then-fail',
    now: '2026-12-03T12:00:00.000Z',
  };
  const find = (id: unknown) => conversations.find((c) => c.athlete.id === id);
  const notFound = () =>
    HttpResponse.json(errorBody('athlete_not_found', 'Atleta não encontrado.'), { status: 404 });

  async function record(request: Request) {
    const url = new URL(request.url);
    const text = await request.clone().text();
    calls.push({
      method: request.method,
      path: url.pathname.replace(/^\/api/, ''),
      query: Object.fromEntries(url.searchParams),
      body: text ? (JSON.parse(text) as unknown) : null,
    });
    return url.searchParams;
  }

  server.use(
    http.get('*/api/chat/unread-count', async ({ request }) => {
      await record(request);
      return HttpResponse.json({ count: conversations.reduce((sum, c) => sum + c.unread, 0) });
    }),
    http.get('*/api/chat/conversations', async ({ request }) => {
      const query = await record(request);
      const search = (query.get('search') ?? '').toLowerCase();
      const from = Number(query.get('cursor') ?? 0);
      const limit = Number(query.get('limit') ?? 20);
      const found = conversations.filter((c) => c.athlete.fullName.toLowerCase().includes(search));
      return HttpResponse.json({
        items: found.slice(from, from + limit).map((c) => ({
          athlete: c.athlete,
          canPost: c.canPost,
          unreadCount: c.unread,
          lastItem: c.items.at(-1) ?? null,
        })),
        nextCursor: found.length > from + limit ? String(from + limit) : null,
      } satisfies ChatConversationList);
    }),
    http.get('*/api/chat/conversations/:athleteId', async ({ request, params }) => {
      const query = await record(request);
      const conversation = find(params.athleteId);
      if (!conversation) return notFound();
      const all = [...conversation.items].sort((a, b) => (place(a) < place(b) ? -1 : 1));
      const after = query.get('after');
      const before = query.get('before');
      const limit = Number(query.get('limit') ?? 30);
      let items: ChatItem[];
      let hasNewer = false;
      let olderCursor: string | null = null;
      if (after !== null) {
        const newer = all.filter((item) => place(item) > after);
        items = newer.slice(0, state.pageSizeAfter);
        hasNewer = newer.length > items.length;
      } else {
        const older = before === null ? all : all.filter((item) => place(item) < before);
        items = older.slice(-limit);
        if (older.length > items.length) olderCursor = place(items[0]!);
      }
      const settled = all.at(-1 - state.lag);
      const newerCursor = hasNewer
        ? place(items.at(-1)!)
        : (settled && place(settled)) || '2000-01-01T00:00:00.000Z|';
      return HttpResponse.json({
        athlete: conversation.athlete,
        canPost: conversation.canPost,
        items,
        olderCursor,
        newerCursor,
        hasNewer,
      });
    }),
    http.post('*/api/chat/conversations/:athleteId/messages', async ({ request, params }) => {
      await record(request);
      const conversation = find(params.athleteId);
      if (!conversation) return notFound();
      const { clientId, body } = (await request.json()) as { clientId: string; body: string };
      const plan = state.nextSend;
      state.nextSend = null;
      if (typeof plan === 'function') return plan();
      const stored =
        conversation.items.find((i) => i.type === 'message' && i.clientId === clientId) ??
        message({ clientId, body, author: me, at: state.now, canDelete: true });
      if (!conversation.items.includes(stored)) conversation.items.push(stored);
      if (plan === 'store-then-fail') return HttpResponse.error();
      return HttpResponse.json(stored, { status: 201 });
    }),
    http.delete(
      '*/api/chat/conversations/:athleteId/messages/:messageId',
      async ({ request, params }) => {
        await record(request);
        const conversation = find(params.athleteId);
        const index = conversation?.items.findIndex((i) => i.id === params.messageId) ?? -1;
        const item = conversation?.items[index];
        if (!conversation || item?.type !== 'message') return notFound();
        conversation.items[index] = { ...item, body: null, deletedAt: state.now, canDelete: false };
        return new HttpResponse(null, { status: 204 });
      },
    ),
    http.put('*/api/chat/conversations/:athleteId/read', async ({ request, params }) => {
      await record(request);
      const conversation = find(params.athleteId);
      if (!conversation) return notFound();
      conversation.unread = 0;
      return new HttpResponse(null, { status: 204 });
    }),
  );

  return {
    state,
    calls,
    /** The recorded calls of one method whose path ends with `end`. */
    callsTo: (method: string, end: string) =>
      calls.filter((call) => call.method === method && call.path.endsWith(end)),
    add(
      athlete: { id: string; fullName: string },
      items: ChatItem[] = [],
      more: Partial<Pick<FakeConversation, 'canPost' | 'unread'>> = {},
    ) {
      const conversation = { athlete, canPost: true, unread: 0, ...more, items: [...items] };
      conversations.push(conversation);
      return conversation;
    },
    remove(athleteId: string) {
      const index = conversations.findIndex((c) => c.athlete.id === athleteId);
      if (index >= 0) conversations.splice(index, 1);
    },
  };
}

export const MARIA_ATHLETE = { id: MARIA_ID, fullName: 'Maria Souza' };
export const PEDRO_ATHLETE = { id: PEDRO_ID, fullName: 'Pedro Souza Lima' };
