import { can, isStaff, type Actor, type ChatMessageBody } from '@escolinha/shared';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import { localDay } from '../../lib/rio-verde-date.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor } from '../auth/auth.repository.js';
import { coachesOfGroups } from '../trainings/assignments.repository.js';
import { assignmentRefOf } from '../trainings/assignments.service.js';
import { athletesWithActiveLogin } from '../trainings/feedback.repository.js';
import {
  decodeConversationCursor,
  decodePosition,
  earlier,
  encodeConversationCursor,
  encodePosition,
  type Position,
} from './chat.cursors.js';
import {
  answerGroups,
  conversationAthletes,
  conversationPage,
  findConversation,
  findItemPosition,
  findMessageByClientId,
  insertMessage,
  lockConversation,
  lockMessage,
  markReadUpTo,
  softDeleteMessage,
  timelineItems,
  unreadByAthlete,
  type ConversationAthlete,
  type Readable,
} from './chat.repository.js';
import type {
  ChatConversationList,
  ChatListQuery,
  ChatMessageItem,
  ChatReadBody,
  ChatTimeline,
  ChatTimelineQuery,
} from './chat.schemas.js';
import { itemView, messageRowView } from './chat.views.js';

// The conversation of an athlete (DEV-351). It belongs to the athlete, so everyone with access
// sees the same messages. Trainings, answers and training comments are read from their own tables
// and pass their own policies. Message bodies are private: no error message or log line here ever
// carries one; the audit row of a deletion is the only copy (as in DEV-172).

export interface ChatDeps {
  db: Db;
  /** The clock for "today" in Rio Verde: which assignments reach the athlete (M5-D9). */
  now: () => Date;
}

// The answer for an athlete that does not exist and for one the caller may not see.
const athleteNotFound = () => notFound('athlete_not_found', 'Atleta não encontrado.');
const itemNotFound = () => notFound('item_not_found', 'Item da conversa não encontrado.');
const messageNotFound = () => notFound('message_not_found', 'Mensagem não encontrada.');
const chatReadOnly = () =>
  forbidden(
    'chat_read_only',
    'Como o(a) atleta já tem acesso ao painel, só ele(a) escreve. Você pode acompanhar a conversa.',
  );
const messageNotAuthor = () =>
  forbidden('message_not_author', 'Só quem escreveu a mensagem pode excluí-la.');
const messageDeleted = () =>
  new HttpError(409, 'message_deleted', 'Esta mensagem já foi excluída.');

// Access

/** The athletes whose conversation the actor may read, by part of the name when given. */
async function readableAthletes(
  db: DbExecutor,
  actor: Actor,
  search?: string,
): Promise<ConversationAthlete[]> {
  const { athleteIds, guardianOfAthleteIds, coachedAthleteIds = [] } = actor.derived;
  const found = await conversationAthletes(db, {
    // Which rows to load; the policy below decides.
    athleteIds: isStaff(actor)
      ? undefined
      : [...new Set([...athleteIds, ...guardianOfAthleteIds, ...coachedAthleteIds])],
    search,
  });
  return found.filter((athlete) => can(actor, 'chat.read', { athleteId: athlete.id }));
}

/**
 * What the actor may read of these conversations, each kind by its own policy: a training as the
 * athlete's week shows it (`athleteWeek.read`), an answer by `feedback.read` and a comment by
 * `feedbackComments.read`, on the loaded assignment with its group's coaches.
 */
async function readableOf(
  deps: ChatDeps,
  db: DbExecutor,
  actor: Actor,
  conversationIds: readonly string[],
  athletesWithLogin: ReadonlySet<string>,
): Promise<Readable> {
  const athleteIds = conversationIds.filter(
    (athleteId) =>
      can(actor, 'chat.read', { athleteId }) && can(actor, 'athleteWeek.read', { athleteId }),
  );
  const groups = await answerGroups(db, athleteIds);
  const coaches = await coachesOfGroups(db, [
    ...new Set(groups.flatMap((group) => group.groupId ?? [])),
  ]);
  return {
    athleteIds,
    today: localDay(deps.now()),
    answerGroups: groups.flatMap((group) => {
      const answer = {
        athleteId: group.athleteId,
        assignment: assignmentRefOf(
          {
            id: group.assignmentId,
            groupId: group.groupId,
            athleteId: group.targetAthleteId,
            createdBy: group.createdBy,
          },
          coaches,
        ),
      };
      const thread = { ...answer, feedbackId: group.feedbackId };
      const canReadAnswers = can(actor, 'feedback.read', answer);
      const canReadComments = can(actor, 'feedbackComments.read', thread);
      if (!canReadAnswers && !canReadComments) return [];
      const canComment = can(actor, 'feedbackComments.post', {
        ...thread,
        athleteHasActiveLogin: athletesWithLogin.has(group.athleteId),
      });
      return [{ ...group, canReadAnswers, canReadComments, canComment }];
    }),
  };
}

/** One conversation for someone who may read it; 404 to everyone else. */
async function readableConversation(db: DbExecutor, actor: Actor, athleteId: string) {
  const athlete = await findConversation(db, athleteId);
  if (!athlete || !can(actor, 'chat.read', { athleteId: athlete.id })) throw athleteNotFound();
  const withLogin = await athletesWithActiveLogin(db, [athlete.id]);
  const canPost = can(actor, 'chat.post', {
    athleteId: athlete.id,
    athleteHasActiveLogin: withLogin.has(athlete.id),
  });
  return { athlete, withLogin, canPost };
}

// Reading

/**
 * `GET /chat/conversations`: every conversation the caller may read, most recent first, each with
 * its newest readable item. An athlete with nothing yet comes last, by name, so staff and coaches
 * find them to start; `search` narrows both by name.
 */
export async function listConversations(
  deps: ChatDeps,
  actor: Actor,
  query: ChatListQuery,
): Promise<ChatConversationList> {
  const { db } = deps;
  const ids = (await readableAthletes(db, actor, query.search)).map((athlete) => athlete.id);
  const withLogin = await athletesWithActiveLogin(db, ids);
  const readable = await readableOf(deps, db, actor, ids, withLogin);
  const [rows, unread] = await Promise.all([
    conversationPage(db, readable, {
      cursor: query.cursor === undefined ? undefined : decodeConversationCursor(query.cursor),
      limit: query.limit + 1,
    }),
    unreadByAthlete(db, actor.userId, readable),
  ]);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map(({ athlete, lastItem }) => ({
      athlete,
      canPost: can(actor, 'chat.post', {
        athleteId: athlete.id,
        athleteHasActiveLogin: withLogin.has(athlete.id),
      }),
      unreadCount: unread.get(athlete.id) ?? 0,
      lastItem: lastItem && itemView(actor, lastItem),
    })),
    nextCursor:
      rows.length > page.length && last
        ? encodeConversationCursor({
            at: last.lastItem?.position.at ?? null,
            athleteId: last.athlete.id,
          })
        : null,
  };
}

/** `GET /chat/unread-count`: the unread counts of every conversation in the list, summed. */
export async function unreadCount(deps: ChatDeps, actor: Actor): Promise<{ count: number }> {
  const ids = (await readableAthletes(deps.db, actor)).map((athlete) => athlete.id);
  const readable = await readableOf(deps, deps.db, actor, ids, new Set());
  const unread = await unreadByAthlete(deps.db, actor.userId, readable);
  return { count: [...unread.values()].reduce((sum, n) => sum + n, 0) };
}

/**
 * `GET /chat/conversations/:athleteId`: the newest items, the ones before `before`, or the ones
 * after `after`, always oldest first.
 */
export async function getTimeline(
  deps: ChatDeps,
  actor: Actor,
  athleteId: string,
  query: ChatTimelineQuery,
): Promise<ChatTimeline> {
  const { db } = deps;
  const { athlete, withLogin, canPost } = await readableConversation(db, actor, athleteId);
  const readable = await readableOf(deps, db, actor, [athlete.id], withLogin);
  const before = query.before === undefined ? undefined : decodePosition(query.before);
  const after = query.after === undefined ? undefined : decodePosition(query.after);
  const rows = await timelineItems(db, readable, { before, after, limit: query.limit + 1 });

  const hasMore = rows.length > query.limit;
  const items = after || !hasMore ? rows.slice(0, query.limit) : rows.slice(1);
  const first = items[0];
  const lastPosition = items.at(-1)?.position;
  const hasNewer = after !== undefined && hasMore;
  // With more waiting, go on from the last item. Otherwise stay behind what may still be
  // committing (`findConversation`), so a poll repeats a recent item instead of missing one.
  const settled: Position = { at: athlete.settledAt, rank: 0, id: athlete.id };
  const newer =
    hasNewer && lastPosition ? lastPosition : earlier(lastPosition ?? after ?? settled, settled);
  return {
    athlete: { id: athlete.id, fullName: athlete.fullName },
    canPost,
    items: items.map((row) => itemView(actor, row)),
    olderCursor: !after && hasMore && first ? encodePosition(first.position) : null,
    newerCursor: encodePosition(newer),
    hasNewer,
  };
}

/**
 * `PUT /chat/conversations/:athleteId/read`: the caller has read up to one item. The training
 * comments up to it are read too, on the marker "Minha semana" uses, so both always agree. An item
 * the caller may not read, or of another conversation, → 404.
 */
export async function markConversationRead(
  deps: ChatDeps,
  actor: Actor,
  athleteId: string,
  item: ChatReadBody,
): Promise<void> {
  const { athlete, withLogin } = await readableConversation(deps.db, actor, athleteId);
  const readable = await readableOf(deps, deps.db, actor, [athlete.id], withLogin);
  const position = await findItemPosition(deps.db, readable, item);
  if (!position) throw itemNotFound();
  await deps.db.transaction((tx) => markReadUpTo(tx, actor.userId, athlete.id, readable, position));
}

// Writing

/**
 * `POST /chat/conversations/:athleteId/messages`: plain text, 1 to 2000 characters. The same
 * author sending the same `clientId` again gets the message already stored, whatever happened to
 * it since. A guardian while the athlete has an active login → 403 `chat_read_only`. Not audited,
 * like a comment (M5-D18).
 */
export async function sendMessage(
  deps: ChatDeps,
  actor: Actor,
  athleteId: string,
  { clientId, body }: ChatMessageBody,
): Promise<ChatMessageItem> {
  return deps.db.transaction(async (tx) => {
    const { athlete, canPost } = await readableConversation(tx, actor, athleteId);
    if (!canPost) throw chatReadOnly();
    await lockConversation(tx, athlete.id);
    const key = { athleteId: athlete.id, authorUserId: actor.userId, clientId };
    const row =
      (await findMessageByClientId(tx, key)) ?? (await insertMessage(tx, { ...key, body }));
    return messageRowView(actor, row);
  });
}

/**
 * `DELETE /chat/conversations/:athleteId/messages/:messageId`: its author, or admin and
 * management. The row stays, marked deleted, its body blanked; the previous text goes to the audit
 * row (`chat_message.delete`) in the same transaction.
 */
export async function deleteMessage(
  deps: ChatDeps,
  actor: Actor,
  athleteId: string,
  messageId: string,
  meta: { ip: string | null },
): Promise<void> {
  await deps.db.transaction(async (tx) => {
    const { athlete } = await readableConversation(tx, actor, athleteId);
    const row = await lockMessage(tx, athlete.id, messageId);
    if (!row) throw messageNotFound();
    const message = { authorUserId: row.author.userId, deleted: row.deletedAt !== null };
    if (!can(actor, 'chat.delete', { athleteId: row.athleteId, message })) {
      throw message.deleted ? messageDeleted() : messageNotAuthor();
    }
    await softDeleteMessage(tx, row.id, actor.userId);
    await recordAudit(tx, {
      actor,
      action: 'chat_message.delete',
      entity: 'chat_message',
      entityId: row.id,
      before: { body: row.body },
      after: { body: null },
      ip: meta.ip,
    });
  });
}
