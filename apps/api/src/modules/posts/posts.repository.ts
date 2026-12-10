import type {
  Actor,
  ActorFeedScope,
  FeedActor,
  PostTarget,
  PostTargetKind,
  PostTargetRole,
  PostType,
} from '@escolinha/shared';
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  athleteGuardians,
  athletes,
  coaches,
  feedReads,
  groupCoaches,
  groupMembers,
  groups,
  people,
  pollOptions,
  pollVotes,
  postComments,
  postImages,
  postLikes,
  posts,
  postTargets,
  users,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

/** Fixed advisory lock key serialising the 3-pinned-posts cap across concurrent transactions. */
const PIN_CAP_LOCK_KEY = 8_007_001;

export interface PostCursor {
  pinnedAt: string | null;
  createdAt: string;
  id: string;
}

export interface PostRow {
  id: string;
  type: PostType;
  title: string;
  body: string | null;
  authorUserId: string;
  authorName: string;
  important: boolean;
  pinnedAt: Date | null;
  pinnedBy: string | null;
  isPublic: boolean;
  commentsOpen: boolean;
  pollMultiple: boolean | null;
  pollClosesAt: Date | null;
  pollClosedAt: Date | null;
  editedAt: Date | null;
  deletedAt: Date | null;
  deletedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PostListRow extends PostRow {
  pinnedAtCursor: string | null;
  createdAtCursor: string;
}

export interface PostTargetRow {
  postId: string;
  kind: PostTargetKind;
  role: PostTargetRole | null;
  groupId: string | null;
  groupName: string | null;
  athleteId: string | null;
  athleteName: string | null;
}

export interface PostImageRow {
  postId: string;
  fileId: string;
  position: number;
  caption: string | null;
}

export interface PollOptionRow {
  id: string;
  postId: string;
  position: number;
  label: string;
}

/**
 * Loads the caller's per-request `ActorFeedScope` (M8-D3, M8-D8).
 * Always populates `activeAthleteIds`, `activeLinkedAthleteIds`, `athleteGroupIds`,
 * `coachedGroupIds` and `personDeleted` so `toFeedActor` and `postReachesSql` share exact semantics.
 */
export async function loadActorFeedScope(db: DbExecutor, actor: Actor): Promise<ActorFeedScope> {
  const [person] = await db
    .select({ deletedAt: people.deletedAt })
    .from(people)
    .where(eq(people.id, actor.personId));

  const personDeleted = !person || person.deletedAt !== null;

  let activeAthleteIds: string[] = [];
  let activeLinkedAthleteIds: string[] = [];
  let athleteGroupIds: string[] = [];

  if (!personDeleted) {
    const ownAthletes = await db
      .select({ id: athletes.id })
      .from(athletes)
      .where(and(eq(athletes.personId, actor.personId), ne(athletes.status, 'inactive')));
    activeAthleteIds = ownAthletes.map((r) => r.id);

    const linkedAthletes = await db
      .select({ id: athletes.id })
      .from(athleteGuardians)
      .innerJoin(athletes, eq(athletes.id, athleteGuardians.athleteId))
      .innerJoin(people, eq(people.id, athletes.personId))
      .where(
        and(
          eq(athleteGuardians.guardianPersonId, actor.personId),
          ne(athletes.status, 'inactive'),
          isNull(people.deletedAt),
        ),
      );
    activeLinkedAthleteIds = linkedAthletes.map((r) => r.id);

    const allActiveAthleteIds = [...new Set([...activeAthleteIds, ...activeLinkedAthleteIds])];
    if (allActiveAthleteIds.length > 0) {
      const memberships = await db
        .selectDistinct({ groupId: groupMembers.groupId })
        .from(groupMembers)
        .innerJoin(groups, eq(groups.id, groupMembers.groupId))
        .where(
          and(
            inArray(groupMembers.athleteId, allActiveAthleteIds),
            isNull(groupMembers.leftAt),
            eq(groups.active, true),
          ),
        );
      athleteGroupIds = memberships.map((r) => r.groupId);
    }
  }

  let coachedGroupIds: string[] = [];
  if (actor.roles.includes('coach')) {
    const coached = await db
      .selectDistinct({ groupId: groupCoaches.groupId })
      .from(groupCoaches)
      .innerJoin(coaches, eq(coaches.id, groupCoaches.coachId))
      .innerJoin(groups, eq(groups.id, groupCoaches.groupId))
      .where(and(eq(coaches.userId, actor.userId), eq(groups.active, true)));
    coachedGroupIds = coached.map((r) => r.groupId);
  }

  return {
    personDeleted,
    activeAthleteIds,
    activeLinkedAthleteIds,
    athleteGroupIds,
    coachedGroupIds,
  };
}

/**
 * SQL twin of `postReaches` (M8-D8). Every post read (list and detail) filters through this clause.
 *
 * Mirrors `postReaches` in `packages/shared/src/feed/audience.ts` rule by rule:
 * 1. The post is not deleted (`deleted_at is null`).
 * 2. Management and admin reach every post.
 * 3. The author reaches their own post.
 * 4. Otherwise, at least one row in `post_targets` matches the actor.
 */
export function postReachesSql(feedActor: FeedActor): SQL {
  const notDeleted = isNull(posts.deletedAt);

  if (feedActor.roles.includes('admin') || feedActor.roles.includes('management')) {
    return notDeleted;
  }

  const isCoach = feedActor.roles.includes('coach');
  const athleteIds = feedActor.personDeleted ? [] : feedActor.athleteIds;
  const linkedAthleteIds = feedActor.personDeleted ? [] : feedActor.linkedAthleteIds;
  const athleteGroupIds = feedActor.personDeleted ? [] : feedActor.athleteGroupIds;

  const targetMatches: SQL[] = [eq(postTargets.kind, 'everyone')];

  if (isCoach) {
    targetMatches.push(and(eq(postTargets.kind, 'role'), eq(postTargets.role, 'coach'))!);
  }
  if (athleteIds.length > 0) {
    targetMatches.push(and(eq(postTargets.kind, 'role'), eq(postTargets.role, 'athlete'))!);
  }
  if (linkedAthleteIds.length > 0) {
    targetMatches.push(and(eq(postTargets.kind, 'role'), eq(postTargets.role, 'guardian'))!);
  }

  const groupIds = [
    ...new Set([...athleteGroupIds, ...(isCoach ? feedActor.coachedGroupIds : [])]),
  ];
  if (groupIds.length > 0) {
    targetMatches.push(and(eq(postTargets.kind, 'group'), inArray(postTargets.groupId, groupIds))!);
  }

  const targetAthleteIds = [
    ...new Set([
      ...athleteIds,
      ...linkedAthleteIds,
      ...(isCoach ? feedActor.coachedAthleteIds : []),
    ]),
  ];
  if (targetAthleteIds.length > 0) {
    targetMatches.push(
      and(eq(postTargets.kind, 'athlete'), inArray(postTargets.athleteId, targetAthleteIds))!,
    );
  }

  const targetExists = sql`exists (select 1 from ${postTargets} where ${and(eq(postTargets.postId, posts.id), or(...targetMatches))})`;

  return and(notDeleted, or(eq(posts.authorUserId, feedActor.userId), targetExists))!;
}

export const postSelectFields = {
  id: posts.id,
  type: posts.type,
  title: posts.title,
  body: posts.body,
  authorUserId: posts.authorUserId,
  authorName: people.fullName,
  important: posts.important,
  pinnedAt: posts.pinnedAt,
  pinnedBy: posts.pinnedBy,
  isPublic: posts.isPublic,
  commentsOpen: posts.commentsOpen,
  pollMultiple: posts.pollMultiple,
  pollClosesAt: posts.pollClosesAt,
  pollClosedAt: posts.pollClosedAt,
  editedAt: posts.editedAt,
  deletedAt: posts.deletedAt,
  deletedBy: posts.deletedBy,
  createdAt: posts.createdAt,
  updatedAt: posts.updatedAt,
};

function cursorCondition(cursor: PostCursor): SQL {
  if (cursor.pinnedAt !== null) {
    return or(
      isNull(posts.pinnedAt),
      and(
        isNotNull(posts.pinnedAt),
        or(
          sql`${posts.pinnedAt} < ${cursor.pinnedAt}::timestamptz`,
          and(
            sql`${posts.pinnedAt} = ${cursor.pinnedAt}::timestamptz`,
            sql`${posts.createdAt} < ${cursor.createdAt}::timestamptz`,
          ),
          and(
            sql`${posts.pinnedAt} = ${cursor.pinnedAt}::timestamptz`,
            sql`${posts.createdAt} = ${cursor.createdAt}::timestamptz`,
            sql`${posts.id} > ${cursor.id}::uuid`,
          ),
        ),
      ),
    )!;
  }

  return and(
    isNull(posts.pinnedAt),
    or(
      sql`${posts.createdAt} < ${cursor.createdAt}::timestamptz`,
      and(
        sql`${posts.createdAt} = ${cursor.createdAt}::timestamptz`,
        sql`${posts.id} > ${cursor.id}::uuid`,
      ),
    ),
  )!;
}

export async function listReachablePosts(
  db: DbExecutor,
  feedActor: FeedActor,
  options: { type?: PostType | undefined; cursor?: PostCursor | undefined; limit: number },
): Promise<PostListRow[]> {
  const conditions: SQL[] = [postReachesSql(feedActor)];
  if (options.type !== undefined) conditions.push(eq(posts.type, options.type));
  if (options.cursor !== undefined) conditions.push(cursorCondition(options.cursor));

  return db
    .select({
      ...postSelectFields,
      pinnedAtCursor: sql<
        string | null
      >`to_char(${posts.pinnedAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      createdAtCursor: sql<string>`to_char(${posts.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
    })
    .from(posts)
    .innerJoin(users, eq(users.id, posts.authorUserId))
    .innerJoin(people, eq(people.id, users.personId))
    .where(and(...conditions))
    .orderBy(sql`${posts.pinnedAt} desc nulls last`, desc(posts.createdAt), asc(posts.id))
    .limit(options.limit);
}

export async function findReachablePostById(
  db: DbExecutor,
  feedActor: FeedActor,
  postId: string,
): Promise<PostRow | undefined> {
  const [row] = await db
    .select(postSelectFields)
    .from(posts)
    .innerJoin(users, eq(users.id, posts.authorUserId))
    .innerJoin(people, eq(people.id, users.personId))
    .where(and(eq(posts.id, postId), postReachesSql(feedActor)));
  return row;
}

/** Locks a reachable, non-deleted post row for an atomic mutation. */
export async function lockReachablePostById(
  tx: DbTransaction,
  feedActor: FeedActor,
  postId: string,
): Promise<PostRow | undefined> {
  const [locked] = await tx
    .select({ id: posts.id })
    .from(posts)
    .where(and(eq(posts.id, postId), postReachesSql(feedActor)))
    .for('update');
  if (!locked) return undefined;
  return findReachablePostById(tx, feedActor, postId);
}

export async function findFeedReadSeenAt(db: DbExecutor, userId: string): Promise<Date | null> {
  const [row] = await db
    .select({ seenAt: feedReads.seenAt })
    .from(feedReads)
    .where(eq(feedReads.userId, userId));
  return row?.seenAt ?? null;
}

export async function findTargetsForPosts(
  db: DbExecutor,
  postIds: readonly string[],
): Promise<PostTargetRow[]> {
  if (postIds.length === 0) return [];
  return db
    .select({
      postId: postTargets.postId,
      kind: postTargets.kind,
      role: postTargets.role,
      groupId: postTargets.groupId,
      groupName: groups.name,
      athleteId: postTargets.athleteId,
      athleteName: people.fullName,
    })
    .from(postTargets)
    .leftJoin(groups, eq(groups.id, postTargets.groupId))
    .leftJoin(athletes, eq(athletes.id, postTargets.athleteId))
    .leftJoin(people, eq(people.id, athletes.personId))
    .where(inArray(postTargets.postId, [...postIds]))
    .orderBy(asc(postTargets.id));
}

export async function findImagesForPosts(
  db: DbExecutor,
  postIds: readonly string[],
): Promise<PostImageRow[]> {
  if (postIds.length === 0) return [];
  return db
    .select({
      postId: postImages.postId,
      fileId: postImages.fileId,
      position: postImages.position,
      caption: postImages.caption,
    })
    .from(postImages)
    .where(inArray(postImages.postId, [...postIds]))
    .orderBy(asc(postImages.position));
}

export async function findPollOptionsForPost(
  db: DbExecutor,
  postId: string,
): Promise<PollOptionRow[]> {
  return db
    .select({
      id: pollOptions.id,
      postId: pollOptions.postId,
      position: pollOptions.position,
      label: pollOptions.label,
    })
    .from(pollOptions)
    .where(eq(pollOptions.postId, postId))
    .orderBy(asc(pollOptions.position));
}

export async function countPollVotesForPost(db: DbExecutor, postId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(pollVotes)
    .where(eq(pollVotes.postId, postId));
  return row?.total ?? 0;
}

export async function findLikeCountsForPosts(
  db: DbExecutor,
  postIds: readonly string[],
): Promise<Map<string, number>> {
  if (postIds.length === 0) return new Map();
  const rows = await db
    .select({ postId: postLikes.postId, total: count() })
    .from(postLikes)
    .where(inArray(postLikes.postId, [...postIds]))
    .groupBy(postLikes.postId);
  return new Map(rows.map((r) => [r.postId, r.total]));
}

export async function findLikedPostIds(
  db: DbExecutor,
  postIds: readonly string[],
  userId: string,
): Promise<Set<string>> {
  if (postIds.length === 0) return new Set();
  const rows = await db
    .select({ postId: postLikes.postId })
    .from(postLikes)
    .where(and(inArray(postLikes.postId, [...postIds]), eq(postLikes.userId, userId)));
  return new Set(rows.map((r) => r.postId));
}

export async function findCommentCountsForPosts(
  db: DbExecutor,
  postIds: readonly string[],
): Promise<Map<string, number>> {
  if (postIds.length === 0) return new Map();
  const rows = await db
    .select({ postId: postComments.postId, total: count() })
    .from(postComments)
    .where(and(inArray(postComments.postId, [...postIds]), isNull(postComments.deletedAt)))
    .groupBy(postComments.postId);
  return new Map(rows.map((r) => [r.postId, r.total]));
}

export async function lockPinCap(tx: DbTransaction): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${PIN_CAP_LOCK_KEY})`);
}

export async function countPinnedPosts(tx: DbExecutor): Promise<number> {
  const [row] = await tx
    .select({ total: count() })
    .from(posts)
    .where(and(isNotNull(posts.pinnedAt), isNull(posts.deletedAt)));
  return row?.total ?? 0;
}

export async function findExistingGroupIds(
  db: DbExecutor,
  groupIds: readonly string[],
): Promise<Set<string>> {
  if (groupIds.length === 0) return new Set();
  const rows = await db
    .select({ id: groups.id })
    .from(groups)
    .where(inArray(groups.id, [...groupIds]));
  return new Set(rows.map((r) => r.id));
}

export async function findExistingAthleteIds(
  db: DbExecutor,
  athleteIds: readonly string[],
): Promise<Set<string>> {
  if (athleteIds.length === 0) return new Set();
  const rows = await db
    .select({ id: athletes.id })
    .from(athletes)
    .where(inArray(athletes.id, [...athleteIds]));
  return new Set(rows.map((r) => r.id));
}

export async function insertPost(
  tx: DbTransaction,
  values: typeof posts.$inferInsert,
): Promise<string> {
  const [row] = await tx.insert(posts).values(values).returning({ id: posts.id });
  if (!row) throw new Error('posts insert returned no row');
  return row.id;
}

export async function updatePost(
  tx: DbTransaction,
  postId: string,
  values: Partial<typeof posts.$inferInsert>,
): Promise<void> {
  await tx.update(posts).set(values).where(eq(posts.id, postId));
}

export async function replacePostTargets(
  tx: DbTransaction,
  postId: string,
  targets: readonly PostTarget[],
): Promise<void> {
  await tx.delete(postTargets).where(eq(postTargets.postId, postId));
  if (targets.length === 0) return;
  await tx.insert(postTargets).values(
    targets.map((target) => ({
      postId,
      kind: target.kind,
      role: target.kind === 'role' ? target.role : null,
      groupId: target.kind === 'group' ? target.groupId : null,
      athleteId: target.kind === 'athlete' ? target.athleteId : null,
    })),
  );
}

export async function replacePollOptions(
  tx: DbTransaction,
  postId: string,
  labels: readonly string[],
): Promise<void> {
  await tx.delete(pollOptions).where(eq(pollOptions.postId, postId));
  if (labels.length === 0) return;
  await tx.insert(pollOptions).values(
    labels.map((label, position) => ({
      postId,
      position,
      label,
    })),
  );
}

export async function listActiveTargetGroups(
  db: DbExecutor,
  restrictToIds?: readonly string[],
): Promise<{ id: string; name: string }[]> {
  if (restrictToIds !== undefined && restrictToIds.length === 0) return [];
  const conditions: SQL[] = [eq(groups.active, true)];
  if (restrictToIds !== undefined) {
    conditions.push(inArray(groups.id, [...restrictToIds]));
  }
  return db
    .select({ id: groups.id, name: groups.name })
    .from(groups)
    .where(and(...conditions))
    .orderBy(asc(groups.name));
}

export async function listActiveTargetAthletes(
  db: DbExecutor,
  restrictToIds?: readonly string[],
): Promise<{ id: string; name: string }[]> {
  if (restrictToIds !== undefined && restrictToIds.length === 0) return [];
  const conditions: SQL[] = [ne(athletes.status, 'inactive'), isNull(people.deletedAt)];
  if (restrictToIds !== undefined) {
    conditions.push(inArray(athletes.id, [...restrictToIds]));
  }
  return db
    .select({ id: athletes.id, name: people.fullName })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(...conditions))
    .orderBy(asc(people.fullName));
}
