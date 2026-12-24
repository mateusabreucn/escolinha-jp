import type { ChatItemType } from '@escolinha/shared';
import { and, eq, ilike, isNull, sql, type SQL } from 'drizzle-orm';
import { athletes, chatMessages, people, users } from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
// The rules on trainings (who an assignment reaches, what an unread comment is) stay in their own
// repositories; the timeline is one query, so it composes them as SQL instead of asking again.
import { reachedPairsSql } from '../trainings/assignments.repository.js';
import { unreadCommentSql } from '../trainings/feedback.repository.js';
import type { ConversationCursor, Position } from './chat.cursors.js';

/** The order of items with the same instant: what happens first comes first. */
export const ITEM_RANK: Record<ChatItemType, number> = {
  training_assigned: 1,
  answer_sent: 2,
  training_comment: 3,
  message: 4,
};

/** A timestamp with its microseconds, in the form `chat.cursors.ts` expects. */
const precise = (value: SQL) =>
  sql`to_char(${value} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/**
 * `column` is one of `ids`, as one parameter however many they are. The parameter itself is the
 * uuid array: cast from text, it would be parsed again for every row.
 */
const isOneOf = (column: SQL, ids: readonly string[]) =>
  sql`${column} = any(${`{${ids.join(',')}}`}::uuid[])`;

// Athletes

export interface ConversationAthlete {
  id: string;
  fullName: string;
}

/** `%`, `_` and `\` typed in a search match themselves, not as LIKE wildcards. */
const containsPattern = (text: string) =>
  `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;

/** The athletes (person not deleted), only `athleteIds` when given, by part of the name. */
export async function conversationAthletes(
  db: DbExecutor,
  filter: { athleteIds?: readonly string[] | undefined; search?: string | undefined },
): Promise<ConversationAthlete[]> {
  if (filter.athleteIds?.length === 0) return [];
  return db
    .select({ id: athletes.id, fullName: people.fullName })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(
      and(
        isNull(people.deletedAt),
        filter.athleteIds ? isOneOf(sql`${athletes.id}`, filter.athleteIds) : undefined,
        filter.search ? ilike(people.fullName, containsPattern(filter.search)) : undefined,
      ),
    );
}

/**
 * The athlete (person not deleted) and an instant a few seconds ago. Trainings, answers and
 * comments are stamped when their transaction starts, so one still committing can appear before
 * an item already shown: nothing older than this instant is expected to appear any more.
 */
export async function findConversation(
  db: DbExecutor,
  athleteId: string,
): Promise<(ConversationAthlete & { settledAt: string }) | undefined> {
  const [row] = await db
    .select({
      id: athletes.id,
      fullName: people.fullName,
      settledAt: sql<string>`${precise(sql`(now() - interval '10 seconds')`)}`,
    })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(eq(athletes.id, athleteId), isNull(people.deletedAt)));
  return row;
}

// Which answers and comments the caller may read

/** What the policies read of an assignment, and one answer to it. */
export interface AnswerGroup {
  athleteId: string;
  groupId: string | null;
  targetAthleteId: string | null;
  createdBy: string | null;
  /** One assignment and one answer of the group, for the policies' references. */
  assignmentId: string;
  feedbackId: string;
}

/**
 * The answers of these athletes, grouped by everything the policies look at in their assignment:
 * its target and its creator. A policy answers the same for a whole group, so the service asks it
 * once per group, and the queries below keep the groups it allowed. A few rows per athlete.
 */
export async function answerGroups(
  db: DbExecutor,
  athleteIds: readonly string[],
): Promise<AnswerGroup[]> {
  if (athleteIds.length === 0) return [];
  const rows = await db.execute<{
    athlete_id: string;
    group_id: string | null;
    target_athlete_id: string | null;
    created_by: string | null;
    assignment_id: string;
    feedback_id: string;
  }>(sql`
    select fb.athlete_id, ta.group_id, ta.athlete_id as target_athlete_id, ta.created_by,
           min(ta.id::text) as assignment_id, min(fb.id::text) as feedback_id
    from training_feedbacks fb
    join training_assignments ta on ta.id = fb.assignment_id
    where ${isOneOf(sql`fb.athlete_id`, athleteIds)}
    group by fb.athlete_id, ta.group_id, ta.athlete_id, ta.created_by
  `);
  return rows.map((row) => ({
    athleteId: row.athlete_id,
    groupId: row.group_id,
    targetAthleteId: row.target_athlete_id,
    createdBy: row.created_by,
    assignmentId: row.assignment_id,
    feedbackId: row.feedback_id,
  }));
}

/** An answer group with what the policies said about it. */
export interface ReadableAnswerGroup extends AnswerGroup {
  canReadAnswers: boolean;
  canReadComments: boolean;
  canComment: boolean;
}

/** What one caller may read of these athletes' conversations. */
export interface Readable {
  athleteIds: readonly string[];
  answerGroups: readonly ReadableAnswerGroup[];
  /** The Rio Verde day, for the assignments that reach an athlete (M5-D9). */
  today: string;
}

/** Stands for "none" in the join below: a plain equality can use a hash or an index. */
const NONE = '00000000-0000-0000-0000-000000000000';

/** The answers (`fb`, with their assignment `ta`) of the allowed groups (`s`). */
const readableAnswers = ({ answerGroups: groups }: Readable) => sql`
  jsonb_to_recordset(${JSON.stringify(
    groups.map((group) => ({
      athlete_id: group.athleteId,
      group_id: group.groupId ?? NONE,
      target_athlete_id: group.targetAthleteId ?? NONE,
      created_by: group.createdBy ?? NONE,
      can_read_answers: group.canReadAnswers,
      can_read_comments: group.canReadComments,
      can_comment: group.canComment,
    })),
  )}::text::jsonb) as s(
    athlete_id uuid, group_id uuid, target_athlete_id uuid, created_by uuid,
    can_read_answers boolean, can_read_comments boolean, can_comment boolean
  )
  join training_feedbacks fb on fb.athlete_id = s.athlete_id
  join training_assignments ta
    on ta.id = fb.assignment_id
   and coalesce(ta.group_id, ${NONE}::uuid) = s.group_id
   and coalesce(ta.athlete_id, ${NONE}::uuid) = s.target_athlete_id
   and coalesce(ta.created_by, ${NONE}::uuid) = s.created_by
`;

// Items

/**
 * Every item of these conversations the caller may read, as its place in the timeline: a message
 * and a training by the conversation's own access, an answer and a comment by their group.
 */
const itemKeys = (readable: Readable) => sql`
  select m.athlete_id, m.created_at as at, ${ITEM_RANK.message}::int as rank, m.id,
         false as can_comment
  from chat_messages m
  where ${isOneOf(sql`m.athlete_id`, readable.athleteIds)}
  union all
  select reached.athlete_id, ta.created_at, ${ITEM_RANK.training_assigned}::int, ta.id, false
  from (${reachedPairsSql(readable.today)}) reached
  join training_assignments ta on ta.id = reached.assignment_id
  where ${isOneOf(sql`reached.athlete_id`, readable.athleteIds)}
  union all
  select fb.athlete_id, fb.created_at, ${ITEM_RANK.answer_sent}::int, fb.id, s.can_comment
  from ${readableAnswers(readable)}
  where s.can_read_answers
  union all
  select fb.athlete_id, c.created_at, ${ITEM_RANK.training_comment}::int, c.id, false
  from ${readableAnswers(readable)}
  join training_feedback_comments c on c.feedback_id = fb.id
  where s.can_read_comments
`;

/**
 * An item with what its view needs. Of an answer, only whether the training was done and the
 * effort are selected: pain, mood and free text are never loaded here.
 */
export interface ItemRow {
  athleteId: string;
  type: ChatItemType;
  position: Position;
  canComment: boolean;
  author: { userId: string; name: string } | null;
  body: string | null;
  clientId: string | null;
  editedAt: string | null;
  deletedAt: string | null;
  assignment: { id: string; date: string; title: string } | null;
  completed: boolean | null;
  effort: number | null;
}

interface RawItem extends Record<string, unknown> {
  athlete_id: string;
  at: string | null;
  rank: number | null;
  id: string | null;
  can_comment: boolean | null;
  author_user_id: string | null;
  author_name: string | null;
  body: string | null;
  client_id: string | null;
  edited_at: string | null;
  deleted_at: string | null;
  assignment_id: string | null;
  date: string | null;
  title: string | null;
  completed: boolean | null;
  rpe: number | null;
}

/** The columns of `RawItem` for the rows of `page` (athlete_id, at, rank, id, can_comment). */
const itemColumns = sql`
  page.athlete_id, ${precise(sql`page.at`)} as at, page.rank, page.id, page.can_comment,
  author.id as author_user_id, author_person.full_name as author_name,
  coalesce(m.body, c.body) as body, m.client_id,
  ${precise(sql`c.edited_at`)} as edited_at,
  ${precise(sql`coalesce(m.deleted_at, c.deleted_at)`)} as deleted_at,
  ta.id as assignment_id, ta.date::text as date, t.title,
  answer.completed, answer.rpe
`;
const itemSources = sql`
  left join chat_messages m on page.rank = ${ITEM_RANK.message}::int and m.id = page.id
  left join training_feedback_comments c
    on page.rank = ${ITEM_RANK.training_comment}::int and c.id = page.id
  left join training_feedbacks answer
    on answer.id = case when page.rank = ${ITEM_RANK.answer_sent}::int then page.id
                        else c.feedback_id end
  left join training_assignments ta
    on ta.id = case when page.rank = ${ITEM_RANK.training_assigned}::int then page.id
                    else answer.assignment_id end
  left join trainings t on t.id = ta.training_id
  left join users author on author.id = coalesce(m.author_user_id, c.author_user_id)
  left join people author_person on author_person.id = author.person_id
`;

const TYPE_OF_RANK = new Map(
  Object.entries(ITEM_RANK).map(([type, rank]) => [rank, type as ChatItemType]),
);

function itemOf(row: RawItem): ItemRow | null {
  const type = row.rank === null ? undefined : TYPE_OF_RANK.get(row.rank);
  if (type === undefined || row.rank === null || row.at === null || row.id === null) return null;
  return {
    athleteId: row.athlete_id,
    type,
    position: { at: row.at, rank: row.rank, id: row.id },
    canComment: row.can_comment === true,
    author:
      row.author_user_id === null || row.author_name === null
        ? null
        : { userId: row.author_user_id, name: row.author_name },
    body: row.body,
    clientId: row.client_id,
    editedAt: row.edited_at,
    deletedAt: row.deleted_at,
    assignment:
      row.assignment_id === null || row.date === null || row.title === null
        ? null
        : { id: row.assignment_id, date: row.date, title: row.title },
    completed: row.completed,
    effort: row.rpe,
  };
}

const positionValue = ({ at, rank, id }: Position) =>
  sql`(${at}::timestamptz, ${rank}::int, ${id}::uuid)`;

/**
 * Up to `limit` items, oldest first: the ones right after `after`, or the newest before `before`,
 * or the newest of all.
 */
export async function timelineItems(
  db: DbExecutor,
  readable: Readable,
  page: { before?: Position | undefined; after?: Position | undefined; limit: number },
): Promise<ItemRow[]> {
  // The bound on `at` alone says the same less precisely, in a form the indexes can use.
  let bound = sql`true`;
  if (page.after) {
    bound = sql`keys.at >= ${page.after.at}::timestamptz
      and (keys.at, keys.rank, keys.id) > ${positionValue(page.after)}`;
  } else if (page.before) {
    bound = sql`keys.at <= ${page.before.at}::timestamptz
      and (keys.at, keys.rank, keys.id) < ${positionValue(page.before)}`;
  }
  const direction = page.after ? sql`asc` : sql`desc`;
  const rows = await db.execute<RawItem>(sql`
    with page as (
      select * from (${itemKeys(readable)}) keys
      where ${bound}
      order by keys.at ${direction}, keys.rank ${direction}, keys.id ${direction}
      limit ${page.limit}
    )
    select ${itemColumns}
    from page ${itemSources}
    order by page.at, page.rank, page.id
  `);
  return rows.flatMap((row) => itemOf(row) ?? []);
}

export interface ConversationRow {
  athlete: ConversationAthlete;
  lastItem: ItemRow | null;
}

/**
 * The conversations with their newest readable item, most recent first; the ones with no item
 * come last, by the athlete's name.
 */
export async function conversationPage(
  db: DbExecutor,
  readable: Readable,
  page: { cursor?: ConversationCursor | undefined; limit: number },
): Promise<ConversationRow[]> {
  if (readable.athleteIds.length === 0) return [];
  const { cursor } = page;
  // The cursor carries no name: the one it stands on is read again here, among the caller's own.
  const afterName = sql`(conversation.full_name, conversation.athlete_id) > (
    select here.full_name, here.athlete_id from conversation here
    where here.athlete_id = ${cursor?.athleteId ?? null}::uuid
  )`;
  let bound = sql`true`;
  if (cursor && cursor.at === null) {
    bound = sql`conversation.at is null and ${afterName}`;
  } else if (cursor) {
    bound = sql`(
      conversation.at < ${cursor.at}::timestamptz
      or (conversation.at = ${cursor.at}::timestamptz and ${afterName})
      or conversation.at is null
    )`;
  }
  const rows = await db.execute<RawItem & { full_name: string }>(sql`
    with last_item as (
      select distinct on (keys.athlete_id) keys.*
      from (${itemKeys(readable)}) keys
      order by keys.athlete_id, keys.at desc, keys.rank desc, keys.id desc
    ),
    conversation as (
      select a.id as athlete_id, p.full_name, l.at, l.rank, l.id, l.can_comment
      from athletes a
      join people p on p.id = a.person_id
      left join last_item l on l.athlete_id = a.id
      where ${isOneOf(sql`a.id`, readable.athleteIds)}
    ),
    page as (
      select * from conversation
      where ${bound}
      order by at desc nulls last, full_name, athlete_id
      limit ${page.limit}
    )
    select ${itemColumns}, page.full_name
    from page ${itemSources}
    order by page.at desc nulls last, page.full_name, page.athlete_id
  `);
  return rows.map((row) => ({
    athlete: { id: row.athlete_id, fullName: row.full_name },
    lastItem: itemOf(row),
  }));
}

/** The place of one item the caller may read, or undefined. */
export async function findItemPosition(
  db: DbExecutor,
  readable: Readable,
  item: { type: ChatItemType; id: string },
): Promise<Position | undefined> {
  const [row] = await db.execute<{ at: string }>(sql`
    select ${precise(sql`keys.at`)} as at
    from (${itemKeys(readable)}) keys
    where keys.rank = ${ITEM_RANK[item.type]}::int and keys.id = ${item.id}::uuid
  `);
  return row && { at: row.at, rank: ITEM_RANK[item.type], id: item.id };
}

// Read markers and unread counts

/**
 * Per athlete, the messages and training comments by others the user has not read. A message is
 * compared with the conversation's marker, a comment with the marker of its answer, the same one
 * "Minha semana" uses (M5-D22).
 */
export async function unreadByAthlete(
  db: DbExecutor,
  userId: string,
  readable: Readable,
): Promise<Map<string, number>> {
  if (readable.athleteIds.length === 0) return new Map();
  const rows = await db.execute<{ athlete_id: string; n: number }>(sql`
    select unread.athlete_id, count(*)::int as n
    from (
      select m.athlete_id
      from chat_messages m
      left join chat_reads r on r.athlete_id = m.athlete_id and r.user_id = ${userId}
      where ${isOneOf(sql`m.athlete_id`, readable.athleteIds)}
        and m.author_user_id <> ${userId}
        and m.deleted_at is null
        and (r.last_read_at is null or m.created_at > r.last_read_at)
      union all
      select fb.athlete_id
      from ${readableAnswers(readable)}
      join training_feedback_comments c on c.feedback_id = fb.id
      left join feedback_comment_reads r on r.feedback_id = fb.id and r.user_id = ${userId}
      where s.can_read_comments and ${unreadCommentSql(userId)}
    ) unread
    group by unread.athlete_id
  `);
  return new Map(rows.map((row) => [row.athlete_id, row.n]));
}

/**
 * Marks as read, up to `position`, the messages and the readable training comments. Each marker
 * takes the instant of the last thing it covers, not of the position, so what is committed later
 * still counts as unread; a marker never moves back.
 */
export async function markReadUpTo(
  tx: DbTransaction,
  userId: string,
  athleteId: string,
  readable: Readable,
  position: Position,
): Promise<void> {
  await tx.execute(sql`
    insert into chat_reads (user_id, athlete_id, last_read_at)
    select ${userId}::uuid, m.athlete_id, max(m.created_at)
    from chat_messages m
    where m.athlete_id = ${athleteId}
      and (m.created_at, ${ITEM_RANK.message}::int, m.id) <= ${positionValue(position)}
    group by m.athlete_id
    on conflict (user_id, athlete_id) do update
      set last_read_at = greatest(chat_reads.last_read_at, excluded.last_read_at)
  `);
  await tx.execute(sql`
    insert into feedback_comment_reads (user_id, feedback_id, last_read_at)
    select ${userId}::uuid, c.feedback_id, max(c.created_at)
    from ${readableAnswers(readable)}
    join training_feedback_comments c on c.feedback_id = fb.id
    where s.can_read_comments
      and (c.created_at, ${ITEM_RANK.training_comment}::int, c.id) <= ${positionValue(position)}
    group by c.feedback_id
    order by c.feedback_id
    on conflict (user_id, feedback_id) do update
      set last_read_at = greatest(feedback_comment_reads.last_read_at, excluded.last_read_at)
  `);
}

// Messages

export interface MessageRow {
  id: string;
  athleteId: string;
  author: { userId: string; name: string };
  body: string;
  clientId: string;
  createdAt: Date;
  deletedAt: Date | null;
}

async function messageWhere(db: DbExecutor, condition: SQL): Promise<MessageRow | undefined> {
  const [row] = await db
    .select({
      id: chatMessages.id,
      athleteId: chatMessages.athleteId,
      author: { userId: chatMessages.authorUserId, name: people.fullName },
      body: chatMessages.body,
      clientId: chatMessages.clientId,
      createdAt: chatMessages.createdAt,
      deletedAt: chatMessages.deletedAt,
    })
    .from(chatMessages)
    .innerJoin(users, eq(users.id, chatMessages.authorUserId))
    .innerJoin(people, eq(people.id, users.personId))
    .where(condition);
  return row;
}

/**
 * Locks the conversation until the transaction ends (the athlete's row, `for no key update`), so
 * messages of one athlete are stored one after the other: the second of two equal sends sees the
 * first, and instants follow the order of the commits. Rows that only reference the athlete do
 * not wait for it.
 */
export async function lockConversation(tx: DbTransaction, athleteId: string): Promise<void> {
  await tx
    .select({ id: athletes.id })
    .from(athletes)
    .where(eq(athletes.id, athleteId))
    .for('no key update');
}

/** The message this author already sent to the conversation with this client id. */
export const findMessageByClientId = (
  db: DbExecutor,
  key: { athleteId: string; authorUserId: string; clientId: string },
): Promise<MessageRow | undefined> =>
  messageWhere(
    db,
    sql`${chatMessages.athleteId} = ${key.athleteId}
      and ${chatMessages.authorUserId} = ${key.authorUserId}
      and ${chatMessages.clientId} = ${key.clientId}`,
  );

/**
 * Inserts the message at the database time, or right after the last one when the clock is not
 * past it. Under `lockConversation`.
 */
export async function insertMessage(
  tx: DbTransaction,
  values: { athleteId: string; authorUserId: string; clientId: string; body: string },
): Promise<MessageRow> {
  const [inserted] = await tx
    .insert(chatMessages)
    .values({
      ...values,
      createdAt: sql`greatest(clock_timestamp(), (
        select max(previous.created_at) + interval '1 microsecond'
        from chat_messages previous where previous.athlete_id = ${values.athleteId}
      ))`,
    })
    .returning({ id: chatMessages.id });
  const row = inserted && (await messageWhere(tx, eq(chatMessages.id, inserted.id)));
  if (!row) throw new Error('chat message insert not visible in its own transaction');
  return row;
}

/** The message of this conversation, locked for update until the transaction ends. */
export async function lockMessage(
  tx: DbTransaction,
  athleteId: string,
  id: string,
): Promise<MessageRow | undefined> {
  const [locked] = await tx
    .select({ id: chatMessages.id })
    .from(chatMessages)
    .where(and(eq(chatMessages.id, id), eq(chatMessages.athleteId, athleteId)))
    .for('update');
  return locked && messageWhere(tx, eq(chatMessages.id, locked.id));
}

/** Soft delete: the row stays, its body blanked; the text survives only in the audit row. */
export async function softDeleteMessage(
  tx: DbTransaction,
  id: string,
  deletedBy: string,
): Promise<void> {
  await tx
    .update(chatMessages)
    .set({ body: '', deletedAt: sql`now()`, deletedBy })
    .where(eq(chatMessages.id, id));
}
