import {
  POST_MAX_PINNED,
  can,
  feedErrorLabels,
  isCoach,
  isStaff,
  pollIsOpen,
  postProblem,
  toFeedActor,
  type Actor,
  type PostCreate,
  type PostRef,
  type PostTarget,
  type PostUpdate,
} from '@escolinha/shared';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { ReloadActor } from '../auth/auth.plugin.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import type { RequestMeta } from '../trainings/trainings.service.js';
import type { FilesApi } from '../files/files.plugin.js';
import type { SiteRevalidator } from '../site/revalidate.js';
import { withPublicCopies, type PublicCopyLog } from './post-images.public.js';
import { buildPollDetail } from './poll-votes.service.js';
import {
  countPinnedPosts,
  countPollVotesForPost,
  findCommentCountsForPosts,
  findExistingAthleteIds,
  findExistingGroupIds,
  findFeedReadSeenAt,
  findImagesForPosts,
  findLikeCountsForPosts,
  findLikedPostIds,
  findPollOptionsForPost,
  findReachablePostById,
  findTargetsForPosts,
  insertPost,
  listActiveTargetAthletes,
  listActiveTargetGroups,
  listReachablePosts,
  loadActorFeedScope,
  lockPinCap,
  lockReachablePostById,
  replacePollOptions,
  replacePostTargets,
  updatePost,
  type PostCursor,
  type PostListRow,
  type PostRow,
  type PostTargetRow,
} from './posts.repository.js';
import type {
  PostDetail,
  PostListItem,
  PostListQuery,
  PostListResponse,
  PostTargetDetail,
  PostTargetsResponse,
} from './posts.schemas.js';

export interface PostsDeps {
  db: Db;
  now: () => Date;
  /** Makes and removes the public copies of a post's images (M9-D10). */
  files: FilesApi;
  log: PublicCopyLog;
  siteRevalidator: SiteRevalidator;
}

const ENTITY = 'post';
const PAGE_SIZE = 20;

export const postNotFound = () => notFound('post_not_found', 'Publicação não encontrada.');

const cursorSchema = z.object({
  pinnedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  id: z.uuid(),
});

function encodeCursor(row: PostListRow): string {
  const payload: PostCursor = {
    pinnedAt: row.pinnedAtCursor,
    createdAt: row.createdAtCursor,
    id: row.id,
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeCursor(raw: string): PostCursor {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    const result = cursorSchema.safeParse(parsed);
    if (!result.success) {
      throw new HttpError(400, 'validation_failed', 'Cursor de paginação inválido.');
    }
    return result.data;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'validation_failed', 'Cursor de paginação inválido.');
  }
}

/**
 * Shared audit helper for pin/unpin, public publish/unpublish, and comments open/close
 * transitions (M8-D15). Called by `createPost`, `updatePostAs`, `setPostPin`, and
 * `setPostCommentsOpen` in the same transaction so dedicated and combined routes always emit
 * identical flag audit rows.
 */
async function recordPostFlagAudits(
  tx: DbTransaction,
  actor: Actor,
  postId: string,
  title: string,
  before: { pinned: boolean; commentsOpen: boolean; isPublic: boolean },
  after: { pinned: boolean; commentsOpen: boolean; isPublic: boolean },
  ip: string | null,
): Promise<void> {
  if (before.pinned !== after.pinned) {
    await recordAudit(tx, {
      actor,
      action: after.pinned ? 'post.pin' : 'post.unpin',
      entity: ENTITY,
      entityId: postId,
      before: { title, pinned: before.pinned },
      after: { title, pinned: after.pinned },
      keyFields: ['title'],
      ip,
    });
  }
  if (before.isPublic !== after.isPublic) {
    await recordAudit(tx, {
      actor,
      action: after.isPublic ? 'post.publish_public' : 'post.unpublish_public',
      entity: ENTITY,
      entityId: postId,
      before: { title, isPublic: before.isPublic },
      after: { title, isPublic: after.isPublic },
      keyFields: ['title'],
      ip,
    });
  }
  if (before.commentsOpen !== after.commentsOpen) {
    await recordAudit(tx, {
      actor,
      action: after.commentsOpen ? 'post.open_comments' : 'post.close_comments',
      entity: ENTITY,
      entityId: postId,
      before: { title, commentsOpen: before.commentsOpen },
      after: { title, commentsOpen: after.commentsOpen },
      keyFields: ['title'],
      ip,
    });
  }
}

export function toPostTarget(row: PostTargetRow): PostTarget {
  switch (row.kind) {
    case 'everyone':
      return { kind: 'everyone' };
    case 'role':
      return { kind: 'role', role: row.role! };
    case 'group':
      return { kind: 'group', groupId: row.groupId! };
    case 'athlete':
      return { kind: 'athlete', athleteId: row.athleteId! };
  }
}

function toTargetDetail(row: PostTargetRow): PostTargetDetail {
  switch (row.kind) {
    case 'everyone':
      return { kind: 'everyone' };
    case 'role':
      return { kind: 'role', role: row.role! };
    case 'group':
      return { kind: 'group', groupId: row.groupId!, name: row.groupName ?? '' };
    case 'athlete':
      return { kind: 'athlete', athleteId: row.athleteId!, name: row.athleteName ?? '' };
  }
}

async function validateTargetsExist(
  tx: DbTransaction,
  targets: readonly PostTarget[],
): Promise<void> {
  const groupIds = [...new Set(targets.filter((t) => t.kind === 'group').map((t) => t.groupId))];
  if (groupIds.length > 0) {
    const existing = await findExistingGroupIds(tx, groupIds);
    if (existing.size !== groupIds.length) {
      throw new HttpError(400, 'group_not_found', 'Grupo não encontrado.');
    }
  }

  const athleteIds = [
    ...new Set(targets.filter((t) => t.kind === 'athlete').map((t) => t.athleteId)),
  ];
  if (athleteIds.length > 0) {
    const existing = await findExistingAthleteIds(tx, athleteIds);
    if (existing.size !== athleteIds.length) {
      throw new HttpError(400, 'athlete_not_found', 'Atleta não encontrado.');
    }
  }
}

export async function buildPostDetail(
  db: DbExecutor,
  actor: Actor,
  row: PostRow,
  postRef: PostRef,
  now: Date,
): Promise<PostDetail> {
  const [targetRows, imageRows, likeCounts, likedIds, commentCounts, poll] = await Promise.all([
    findTargetsForPosts(db, [row.id]),
    findImagesForPosts(db, [row.id]),
    findLikeCountsForPosts(db, [row.id]),
    findLikedPostIds(db, [row.id], actor.userId),
    findCommentCountsForPosts(db, [row.id]),
    row.type === 'poll' ? buildPollDetail(db, actor, row, postRef, now) : Promise.resolve(null),
  ]);

  const showTargets = isStaff(actor) || row.authorUserId === actor.userId;

  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    author: { userId: row.authorUserId, name: row.authorName },
    important: row.important,
    pinnedAt: row.pinnedAt ? row.pinnedAt.toISOString() : null,
    isPublic: row.isPublic,
    commentsOpen: row.commentsOpen,
    editedAt: row.editedAt ? row.editedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    targets: showTargets ? targetRows.map(toTargetDetail) : null,
    images: imageRows.map((img) => ({
      fileId: img.fileId,
      position: img.position,
      caption: img.caption,
    })),
    likeCount: likeCounts.get(row.id) ?? 0,
    liked: likedIds.has(row.id),
    commentCount: commentCounts.get(row.id) ?? 0,
    poll,
    canEdit: can(actor, 'posts.update', postRef),
    canDelete: can(actor, 'posts.delete', postRef),
    canPin: can(actor, 'posts.pin'),
    canManageComments: can(actor, 'posts.closeComments', postRef),
  };
}

export async function buildPostListItems(
  db: DbExecutor,
  actor: Actor,
  rows: readonly PostRow[],
  now: Date,
): Promise<PostListItem[]> {
  if (rows.length === 0) return [];
  const postIds = rows.map((r) => r.id);

  const [imageRows, likeCounts, likedIds, commentCounts] = await Promise.all([
    findImagesForPosts(db, postIds),
    findLikeCountsForPosts(db, postIds),
    findLikedPostIds(db, postIds, actor.userId),
    findCommentCountsForPosts(db, postIds),
  ]);

  const firstImageByPost = new Map<string, { fileId: string; caption: string | null }>();
  for (const img of imageRows) {
    if (!firstImageByPost.has(img.postId)) {
      firstImageByPost.set(img.postId, { fileId: img.fileId, caption: img.caption });
    }
  }

  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    author: { userId: row.authorUserId, name: row.authorName },
    important: row.important,
    pinnedAt: row.pinnedAt ? row.pinnedAt.toISOString() : null,
    isPublic: row.isPublic,
    commentsOpen: row.commentsOpen,
    editedAt: row.editedAt ? row.editedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    firstImage: firstImageByPost.get(row.id) ?? null,
    likeCount: likeCounts.get(row.id) ?? 0,
    liked: likedIds.has(row.id),
    commentCount: commentCounts.get(row.id) ?? 0,
    pollOpen:
      row.type === 'poll'
        ? pollIsOpen(
            {
              type: row.type,
              deletedAt: row.deletedAt,
              pollClosesAt: row.pollClosesAt,
              pollClosedAt: row.pollClosedAt,
            },
            now,
          )
        : null,
  }));
}

export async function listPosts(
  deps: PostsDeps,
  actor: Actor,
  query: PostListQuery,
): Promise<PostListResponse> {
  if (!can(actor, 'posts.list')) throw forbidden();
  const cursor = query.cursor !== undefined ? decodeCursor(query.cursor) : undefined;
  const scope = await loadActorFeedScope(deps.db, actor);
  const feedActor = toFeedActor(actor, scope);
  const now = deps.now();

  const [rows, seenAt] = await Promise.all([
    listReachablePosts(deps.db, feedActor, {
      type: query.type,
      cursor,
      limit: PAGE_SIZE + 1,
    }),
    findFeedReadSeenAt(deps.db, actor.userId),
  ]);

  const hasMore = rows.length > PAGE_SIZE;
  const pageRows = hasMore ? rows.slice(0, PAGE_SIZE) : rows;
  const items = await buildPostListItems(deps.db, actor, pageRows, now);

  const lastRow = pageRows[pageRows.length - 1];
  return {
    items,
    nextCursor: hasMore && lastRow ? encodeCursor(lastRow) : null,
    seenAt: seenAt ? seenAt.toISOString() : null,
  };
}

export async function getPost(deps: PostsDeps, actor: Actor, postId: string): Promise<PostDetail> {
  const scope = await loadActorFeedScope(deps.db, actor);
  const feedActor = toFeedActor(actor, scope);
  const row = await findReachablePostById(deps.db, feedActor, postId);
  if (!row) throw postNotFound();

  const targetRows = await findTargetsForPosts(deps.db, [row.id]);
  const postRef: PostRef = {
    postId: row.id,
    authorUserId: row.authorUserId,
    deletedAt: row.deletedAt,
    targets: targetRows.map(toPostTarget),
    scope,
  };
  if (!can(actor, 'posts.read', postRef)) throw postNotFound();

  return buildPostDetail(deps.db, actor, row, postRef, deps.now());
}

export async function listPostTargets(deps: PostsDeps, actor: Actor): Promise<PostTargetsResponse> {
  if (!isStaff(actor) && !isCoach(actor)) throw forbidden();

  if (isStaff(actor)) {
    const [activeGroups, activeAthletes] = await Promise.all([
      listActiveTargetGroups(deps.db),
      listActiveTargetAthletes(deps.db),
    ]);
    return { groups: activeGroups, athletes: activeAthletes };
  }

  const scope = await loadActorFeedScope(deps.db, actor);
  const [coachedGroups, coachedAthletes] = await Promise.all([
    listActiveTargetGroups(deps.db, scope.coachedGroupIds ?? []),
    listActiveTargetAthletes(deps.db, actor.derived.coachedAthleteIds ?? []),
  ]);
  return { groups: coachedGroups, athletes: coachedAthletes };
}

export async function createPost(
  deps: PostsDeps,
  actor: Actor,
  input: PostCreate,
  meta: RequestMeta,
): Promise<PostDetail> {
  if (!isStaff(actor) && !isCoach(actor)) throw forbidden();

  if (input.isPublic && !can(actor, 'posts.makePublic')) {
    throw forbidden('public_not_allowed', feedErrorLabels.public_not_allowed);
  }
  if (input.pinned && !can(actor, 'posts.pin')) {
    throw forbidden('pin_not_allowed', feedErrorLabels.pin_not_allowed);
  }

  const scope = await loadActorFeedScope(deps.db, actor);
  if (
    !can(actor, 'posts.create', {
      targets: input.targets,
      pin: input.pinned,
      isPublic: input.isPublic,
      scope,
    })
  ) {
    throw forbidden('target_not_allowed', feedErrorLabels.target_not_allowed);
  }

  const now = deps.now();
  const normalizedBody =
    input.body === undefined || input.body === null || input.body.trim().length === 0
      ? null
      : input.body;

  const problem = postProblem(
    {
      type: input.type,
      body: normalizedBody,
      targets: input.targets,
      isPublic: input.isPublic,
      pollOptions: input.pollOptions,
      newPollClosesAt: input.pollClosesAt ?? null,
    },
    now,
  );
  if (problem !== null) {
    throw new HttpError(400, problem, feedErrorLabels[problem]);
  }

  const feedActor = toFeedActor(actor, scope);

  const detail = await deps.db.transaction(async (tx) => {
    await validateTargetsExist(tx, input.targets);

    if (input.pinned) {
      await lockPinCap(tx);
      const pinnedCount = await countPinnedPosts(tx);
      if (pinnedCount >= POST_MAX_PINNED) {
        throw new HttpError(409, 'too_many_pinned', feedErrorLabels.too_many_pinned);
      }
    }

    const postId = await insertPost(tx, {
      type: input.type,
      title: input.title,
      body: normalizedBody,
      authorUserId: actor.userId,
      important: input.important,
      pinnedAt: input.pinned ? now : null,
      pinnedBy: input.pinned ? actor.userId : null,
      isPublic: input.isPublic,
      commentsOpen: input.commentsOpen,
      pollMultiple: input.type === 'poll' ? (input.pollMultiple ?? false) : null,
      pollClosesAt:
        input.type === 'poll' && input.pollClosesAt ? new Date(input.pollClosesAt) : null,
      createdAt: now,
      updatedAt: now,
    });

    await replacePostTargets(tx, postId, input.targets);
    if (input.type === 'poll' && input.pollOptions) {
      await replacePollOptions(tx, postId, input.pollOptions);
    }

    await recordAudit(tx, {
      actor,
      action: 'post.create',
      entity: ENTITY,
      entityId: postId,
      after: {
        type: input.type,
        title: input.title,
        important: input.important,
        pinned: input.pinned,
        isPublic: input.isPublic,
        commentsOpen: input.commentsOpen,
        targetCount: input.targets.length,
      },
      keyFields: ['title'],
      ip: meta.ip,
    });
    await recordPostFlagAudits(
      tx,
      actor,
      postId,
      input.title,
      { pinned: false, commentsOpen: true, isPublic: false },
      { pinned: input.pinned, commentsOpen: input.commentsOpen, isPublic: input.isPublic },
      meta.ip,
    );

    const row = await findReachablePostById(tx, feedActor, postId);
    if (!row) throw postNotFound();
    const postRef: PostRef = {
      postId: row.id,
      authorUserId: row.authorUserId,
      deletedAt: row.deletedAt,
      targets: input.targets,
      scope,
    };
    return buildPostDetail(tx, actor, row, postRef, now);
  });
  if (input.isPublic) deps.siteRevalidator.notify();
  return detail;
}

export async function updatePostAs(
  deps: PostsDeps,
  postId: string,
  input: PostUpdate,
  reloadActor: ReloadActor,
  meta: RequestMeta,
): Promise<PostDetail> {
  const now = deps.now();

  let shouldRevalidate = false;
  const detail = await withPublicCopies(deps, (copies) =>
    deps.db.transaction(async (tx) => {
      // The caller as they are now: this runs again after the images of the post were copied.
      const actor = await reloadActor(tx);
      const scope = await loadActorFeedScope(tx, actor);
      const feedActor = toFeedActor(actor, scope);
      const row = await lockReachablePostById(tx, feedActor, postId);
      if (!row) throw postNotFound();

      const existingTargetRows = await findTargetsForPosts(tx, [row.id]);
      const existingTargets = existingTargetRows.map(toPostTarget);
      const postRef: PostRef = {
        postId: row.id,
        authorUserId: row.authorUserId,
        deletedAt: row.deletedAt,
        targets: existingTargets,
        scope,
      };
      if (!can(actor, 'posts.read', postRef)) throw postNotFound();

      if (!isStaff(actor) && !(isCoach(actor) && row.authorUserId === actor.userId)) {
        throw forbidden();
      }

      if (input.isPublic !== undefined && !can(actor, 'posts.makePublic')) {
        throw forbidden('public_not_allowed', feedErrorLabels.public_not_allowed);
      }
      if (input.pinned !== undefined && !can(actor, 'posts.pin')) {
        throw forbidden('pin_not_allowed', feedErrorLabels.pin_not_allowed);
      }
      if (
        !can(actor, 'posts.update', {
          ...postRef,
          nextTargets: input.targets,
          pin: input.pinned,
          isPublic: input.isPublic,
        })
      ) {
        throw forbidden('target_not_allowed', feedErrorLabels.target_not_allowed);
      }

      // DEV-261 review: `postUpdateSchema` accepts poll fields on non-poll posts; refuse them cleanly.
      if (
        row.type !== 'poll' &&
        (input.pollOptions !== undefined ||
          input.pollMultiple !== undefined ||
          input.pollClosesAt !== undefined)
      ) {
        throw new HttpError(
          400,
          'validation_failed',
          'Apenas enquetes aceitam opções, múltipla escolha ou data de encerramento.',
        );
      }

      let existingPollOptionLabels: string[] | undefined;
      if (row.type === 'poll') {
        const [existingOptions, voteCount] = await Promise.all([
          findPollOptionsForPost(tx, row.id),
          countPollVotesForPost(tx, row.id),
        ]);
        existingPollOptionLabels = existingOptions.map((o) => o.label);

        if (
          (input.pollOptions !== undefined || input.pollMultiple !== undefined) &&
          voteCount > 0
        ) {
          throw new HttpError(409, 'poll_options_locked', feedErrorLabels.poll_options_locked);
        }
      }

      const nextBody =
        input.body !== undefined
          ? input.body === null || input.body.trim().length === 0
            ? null
            : input.body
          : row.body;
      const nextTargets = input.targets ?? existingTargets;
      const nextIsPublic = input.isPublic ?? row.isPublic;
      const nextPollOptions =
        row.type === 'poll' ? (input.pollOptions ?? existingPollOptionLabels) : undefined;
      const hasNewPollClosesAt = input.pollClosesAt !== undefined;

      const problem = postProblem(
        {
          type: row.type,
          body: nextBody,
          targets: nextTargets,
          isPublic: nextIsPublic,
          pollOptions: nextPollOptions,
          newPollClosesAt: hasNewPollClosesAt ? input.pollClosesAt : undefined,
        },
        now,
      );
      if (problem !== null) {
        throw new HttpError(400, problem, feedErrorLabels[problem]);
      }

      if (input.targets !== undefined) {
        await validateTargetsExist(tx, input.targets);
      }

      let nextPinnedAt = row.pinnedAt;
      let nextPinnedBy = row.pinnedBy;
      if (input.pinned === true && row.pinnedAt === null) {
        await lockPinCap(tx);
        const pinnedCount = await countPinnedPosts(tx);
        if (pinnedCount >= POST_MAX_PINNED) {
          throw new HttpError(409, 'too_many_pinned', feedErrorLabels.too_many_pinned);
        }
        nextPinnedAt = now;
        nextPinnedBy = actor.userId;
      } else if (input.pinned === false && row.pinnedAt !== null) {
        nextPinnedAt = null;
        nextPinnedBy = null;
      }

      const nextTitle = input.title ?? row.title;
      const nextImportant = input.important ?? row.important;
      const nextCommentsOpen = input.commentsOpen ?? row.commentsOpen;
      const nextPollMultiple =
        row.type === 'poll' ? (input.pollMultiple ?? row.pollMultiple ?? false) : null;
      const nextPollClosesAt =
        row.type === 'poll'
          ? hasNewPollClosesAt
            ? input.pollClosesAt
              ? new Date(input.pollClosesAt)
              : null
            : row.pollClosesAt
          : null;

      await updatePost(tx, row.id, {
        title: nextTitle,
        body: nextBody,
        important: nextImportant,
        pinnedAt: nextPinnedAt,
        pinnedBy: nextPinnedBy,
        isPublic: nextIsPublic,
        commentsOpen: nextCommentsOpen,
        pollMultiple: nextPollMultiple,
        pollClosesAt: nextPollClosesAt,
        editedAt: now,
        updatedAt: now,
      });

      if (input.targets !== undefined) {
        await replacePostTargets(tx, row.id, input.targets);
      }
      if (row.type === 'poll' && input.pollOptions !== undefined) {
        await replacePollOptions(tx, row.id, input.pollOptions);
      }
      // M9-D10: copies appear when the post becomes public and go when it stops being public.
      await copies.sync(tx, row.id, nextIsPublic, actor.userId);

      await recordAudit(tx, {
        actor,
        action: 'post.update',
        entity: ENTITY,
        entityId: row.id,
        before: {
          title: row.title,
          body: row.body,
          important: row.important,
          pinned: row.pinnedAt !== null,
          isPublic: row.isPublic,
          commentsOpen: row.commentsOpen,
          targetCount: existingTargets.length,
          pollMultiple: row.pollMultiple,
          pollClosesAt: row.pollClosesAt ? row.pollClosesAt.toISOString() : null,
        },
        after: {
          title: nextTitle,
          body: nextBody,
          important: nextImportant,
          pinned: nextPinnedAt !== null,
          isPublic: nextIsPublic,
          commentsOpen: nextCommentsOpen,
          targetCount: nextTargets.length,
          pollMultiple: nextPollMultiple,
          pollClosesAt: nextPollClosesAt ? nextPollClosesAt.toISOString() : null,
        },
        // M8-D15: never store the post body in audit_logs.
        sensitiveFields: ['body'],
        keyFields: ['title'],
        ip: meta.ip,
      });
      await recordPostFlagAudits(
        tx,
        actor,
        row.id,
        nextTitle,
        { pinned: row.pinnedAt !== null, commentsOpen: row.commentsOpen, isPublic: row.isPublic },
        { pinned: nextPinnedAt !== null, commentsOpen: nextCommentsOpen, isPublic: nextIsPublic },
        meta.ip,
      );

      const updated = await findReachablePostById(tx, feedActor, row.id);
      if (!updated) throw postNotFound();
      const updatedRef: PostRef = {
        ...postRef,
        targets: nextTargets,
      };
      shouldRevalidate = row.isPublic || nextIsPublic;
      return buildPostDetail(tx, actor, updated, updatedRef, now);
    }),
  );
  if (shouldRevalidate) deps.siteRevalidator.notify();
  return detail;
}

export async function deletePostAs(
  deps: PostsDeps,
  actor: Actor,
  postId: string,
  meta: RequestMeta,
): Promise<void> {
  const scope = await loadActorFeedScope(deps.db, actor);
  const feedActor = toFeedActor(actor, scope);
  const now = deps.now();

  let wasPublic = false;
  await withPublicCopies(deps, (copies) =>
    deps.db.transaction(async (tx) => {
      const row = await lockReachablePostById(tx, feedActor, postId);
      if (!row) throw postNotFound();

      const targetRows = await findTargetsForPosts(tx, [row.id]);
      const postRef: PostRef = {
        postId: row.id,
        authorUserId: row.authorUserId,
        deletedAt: row.deletedAt,
        targets: targetRows.map(toPostTarget),
        scope,
      };
      if (!can(actor, 'posts.read', postRef)) throw postNotFound();
      if (!can(actor, 'posts.delete', postRef)) throw forbidden();

      await updatePost(tx, row.id, {
        deletedAt: now,
        deletedBy: actor.userId,
        updatedAt: now,
      });
      // M9-D10: a deleted post keeps no public copy.
      await copies.sync(tx, row.id, false, actor.userId);
      wasPublic = row.isPublic;

      await recordAudit(tx, {
        actor,
        action: 'post.delete',
        entity: ENTITY,
        entityId: row.id,
        before: { title: row.title, deletedAt: null },
        after: { title: row.title, deletedAt: now.toISOString() },
        keyFields: ['title'],
        ip: meta.ip,
      });
    }),
  );
  if (wasPublic) deps.siteRevalidator.notify();
}

export async function setPostPin(
  deps: PostsDeps,
  actor: Actor,
  postId: string,
  pinned: boolean,
  meta: RequestMeta,
): Promise<PostDetail> {
  const scope = await loadActorFeedScope(deps.db, actor);
  const feedActor = toFeedActor(actor, scope);
  const now = deps.now();

  return deps.db.transaction(async (tx) => {
    const row = await lockReachablePostById(tx, feedActor, postId);
    if (!row) throw postNotFound();

    const targetRows = await findTargetsForPosts(tx, [row.id]);
    const postRef: PostRef = {
      postId: row.id,
      authorUserId: row.authorUserId,
      deletedAt: row.deletedAt,
      targets: targetRows.map(toPostTarget),
      scope,
    };
    if (!can(actor, 'posts.read', postRef)) throw postNotFound();
    if (!can(actor, 'posts.pin')) {
      throw forbidden('pin_not_allowed', feedErrorLabels.pin_not_allowed);
    }

    const currentlyPinned = row.pinnedAt !== null;
    if (pinned && !currentlyPinned) {
      await lockPinCap(tx);
      const pinnedCount = await countPinnedPosts(tx);
      if (pinnedCount >= POST_MAX_PINNED) {
        throw new HttpError(409, 'too_many_pinned', feedErrorLabels.too_many_pinned);
      }
      await updatePost(tx, row.id, {
        pinnedAt: now,
        pinnedBy: actor.userId,
        updatedAt: now,
      });
    } else if (!pinned && currentlyPinned) {
      await updatePost(tx, row.id, {
        pinnedAt: null,
        pinnedBy: null,
        updatedAt: now,
      });
    }
    await recordPostFlagAudits(
      tx,
      actor,
      row.id,
      row.title,
      { pinned: currentlyPinned, commentsOpen: row.commentsOpen, isPublic: row.isPublic },
      { pinned, commentsOpen: row.commentsOpen, isPublic: row.isPublic },
      meta.ip,
    );

    const updated = await findReachablePostById(tx, feedActor, row.id);
    if (!updated) throw postNotFound();
    return buildPostDetail(tx, actor, updated, postRef, now);
  });
}

export async function setPostCommentsOpen(
  deps: PostsDeps,
  actor: Actor,
  postId: string,
  commentsOpen: boolean,
  meta: RequestMeta,
): Promise<PostDetail> {
  const scope = await loadActorFeedScope(deps.db, actor);
  const feedActor = toFeedActor(actor, scope);
  const now = deps.now();

  return deps.db.transaction(async (tx) => {
    const row = await lockReachablePostById(tx, feedActor, postId);
    if (!row) throw postNotFound();

    const targetRows = await findTargetsForPosts(tx, [row.id]);
    const postRef: PostRef = {
      postId: row.id,
      authorUserId: row.authorUserId,
      deletedAt: row.deletedAt,
      targets: targetRows.map(toPostTarget),
      scope,
    };
    if (!can(actor, 'posts.read', postRef)) throw postNotFound();
    if (!can(actor, 'posts.closeComments', postRef)) throw forbidden();

    if (row.commentsOpen !== commentsOpen) {
      await updatePost(tx, row.id, { commentsOpen, updatedAt: now });
      await recordPostFlagAudits(
        tx,
        actor,
        row.id,
        row.title,
        { pinned: row.pinnedAt !== null, commentsOpen: row.commentsOpen, isPublic: row.isPublic },
        { pinned: row.pinnedAt !== null, commentsOpen, isPublic: row.isPublic },
        meta.ip,
      );
    }

    const updated = await findReachablePostById(tx, feedActor, row.id);
    if (!updated) throw postNotFound();
    return buildPostDetail(tx, actor, updated, postRef, now);
  });
}
