import {
  can,
  canVote,
  feedErrorLabels,
  pollIsOpen,
  toFeedActor,
  voteIsValid,
  type Actor,
  type PollRef,
  type PollResultsRef,
  type PollVoteBody,
  type PostRef,
} from '@escolinha/shared';
import { forbidden, HttpError } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor } from '../auth/auth.repository.js';
import type { RequestMeta } from '../trainings/trainings.service.js';
import {
  deletePollVotesForUser,
  findPollVoteCountsByOption,
  findPollVotersByOption,
  findUserPollVoteOptionIds,
  insertPollVotes,
} from './poll-votes.repository.js';
import {
  countPollVotesForPost,
  findPollOptionsForPost,
  findReachablePostById,
  findTargetsForPosts,
  loadActorFeedScope,
  lockReachablePostById,
  updatePost,
  type PostRow,
} from './posts.repository.js';
import type { PostDetail, PostPollDetail, PostPollVoter } from './posts.schemas.js';
import { buildPostDetail, postNotFound, toPostTarget, type PostsDeps } from './posts.service.js';

const ENTITY = 'post';

/**
 * Hydrates the poll block of a post shaped strictly for the caller (M8-D11, §4.1):
 * - `view: 'full'` (with counts and voter names) ONLY when `pollVotes.readVoters` allows it
 *   (management, admin, and the post's coach author).
 * - `view: 'reader'` (no `voters` key at all) for everyone else; counts are populated ONLY when
 *   `pollVotes.readResults` allows it (voter after voting, or anyone once closed), else `null`.
 */
export async function buildPollDetail(
  db: DbExecutor,
  actor: Actor,
  row: PostRow,
  postRef: PostRef,
  now: Date,
): Promise<PostPollDetail> {
  const [options, myOptionIds] = await Promise.all([
    findPollOptionsForPost(db, row.id),
    findUserPollVoteOptionIds(db, row.id, actor.userId),
  ]);

  const isOpen = pollIsOpen(
    {
      type: row.type,
      deletedAt: row.deletedAt,
      pollClosesAt: row.pollClosesAt,
      pollClosedAt: row.pollClosedAt,
    },
    now,
  );

  const pollRef: PollRef = { ...postRef, pollOpen: isOpen };
  const pollResultsRef: PollResultsRef = { ...pollRef, actorHasVoted: myOptionIds.length > 0 };

  const canVoteFlag = can(actor, 'pollVotes.cast', pollRef);
  const canCloseFlag = isOpen && can(actor, 'posts.closePoll', postRef);
  const canReadResults = can(actor, 'pollVotes.readResults', pollResultsRef);
  const canReadVoters = can(actor, 'pollVotes.readVoters', postRef);

  const common = {
    multiple: row.pollMultiple ?? false,
    closesAt: row.pollClosesAt ? row.pollClosesAt.toISOString() : null,
    closedAt: row.pollClosedAt ? row.pollClosedAt.toISOString() : null,
    isOpen,
    myOptionIds,
    canVote: canVoteFlag,
    canClose: canCloseFlag,
  };

  if (canReadVoters && canReadResults) {
    const voterRows = await findPollVotersByOption(db, row.id);
    const votersByOption = new Map<string, PostPollVoter[]>();
    const distinctVoters = new Set<string>();
    for (const vote of voterRows) {
      distinctVoters.add(vote.userId);
      const list = votersByOption.get(vote.optionId);
      const entry: PostPollVoter = { userId: vote.userId, name: vote.voterName };
      if (list) {
        list.push(entry);
      } else {
        votersByOption.set(vote.optionId, [entry]);
      }
    }

    return {
      view: 'full',
      ...common,
      hasVotes: voterRows.length > 0,
      totalVoters: distinctVoters.size,
      options: options.map((opt) => {
        const voters = votersByOption.get(opt.id) ?? [];
        return {
          id: opt.id,
          position: opt.position,
          label: opt.label,
          voteCount: voters.length,
          voters,
        };
      }),
    };
  }

  if (canReadResults) {
    const { countsByOption, totalVoters } = await findPollVoteCountsByOption(db, row.id);
    return {
      view: 'reader',
      ...common,
      hasVotes: totalVoters > 0,
      totalVoters,
      options: options.map((opt) => ({
        id: opt.id,
        position: opt.position,
        label: opt.label,
        voteCount: countsByOption.get(opt.id) ?? 0,
      })),
    };
  }

  const totalVotes = await countPollVotesForPost(db, row.id);
  return {
    view: 'reader',
    ...common,
    hasVotes: totalVotes > 0,
    totalVoters: null,
    options: options.map((opt) => ({
      id: opt.id,
      position: opt.position,
      label: opt.label,
      voteCount: null,
    })),
  };
}

/**
 * `PUT /posts/:id/vote` (M8-D11): replaces the caller's vote set atomically under a `FOR UPDATE`
 * lock on the post row. Validates that every `optionId` belongs to `:id` and writes `post_id`
 * from the validated option row. Not audited (M8-D15).
 */
export async function castPollVote(
  deps: PostsDeps,
  actor: Actor,
  postId: string,
  input: PollVoteBody,
): Promise<PostPollDetail> {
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

    if (row.type !== 'poll') {
      throw new HttpError(400, 'invalid_vote', feedErrorLabels.invalid_vote);
    }

    const isOpen = pollIsOpen(
      {
        type: row.type,
        deletedAt: row.deletedAt,
        pollClosesAt: row.pollClosesAt,
        pollClosedAt: row.pollClosedAt,
      },
      now,
    );
    const pollRef: PollRef = { ...postRef, pollOpen: isOpen };
    if (!can(actor, 'pollVotes.cast', pollRef)) {
      if (!canVote(feedActor)) {
        throw forbidden('vote_not_allowed', feedErrorLabels.vote_not_allowed);
      }
      if (!isOpen) {
        throw new HttpError(409, 'poll_closed', feedErrorLabels.poll_closed);
      }
      throw forbidden('vote_not_allowed', feedErrorLabels.vote_not_allowed);
    }

    const options = await findPollOptionsForPost(tx, row.id);
    const optionById = new Map(options.map((opt) => [opt.id, opt]));

    if (
      !voteIsValid(input.optionIds, {
        pollMultiple: row.pollMultiple ?? false,
        validOptionIds: options.map((opt) => opt.id),
      })
    ) {
      throw new HttpError(400, 'invalid_vote', feedErrorLabels.invalid_vote);
    }

    const validatedOptions = input.optionIds.map((id) => optionById.get(id));
    if (validatedOptions.some((opt) => !opt || opt.postId !== row.id)) {
      throw new HttpError(400, 'invalid_vote', feedErrorLabels.invalid_vote);
    }

    await deletePollVotesForUser(tx, row.id, actor.userId);
    await insertPollVotes(
      tx,
      validatedOptions.map((opt) => ({
        optionId: opt!.id,
        userId: actor.userId,
        postId: opt!.postId,
        votedAt: now,
      })),
    );

    return buildPollDetail(tx, actor, row, postRef, now);
  });
}

/**
 * `DELETE /posts/:id/vote` (M8-D11): idempotent withdrawal of the caller's vote set while the
 * poll is open, serialized under a `FOR UPDATE` lock on the post row. Not audited (M8-D15).
 */
export async function withdrawPollVote(
  deps: PostsDeps,
  actor: Actor,
  postId: string,
): Promise<PostPollDetail> {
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

    if (row.type !== 'poll') {
      throw new HttpError(400, 'invalid_vote', feedErrorLabels.invalid_vote);
    }

    const isOpen = pollIsOpen(
      {
        type: row.type,
        deletedAt: row.deletedAt,
        pollClosesAt: row.pollClosesAt,
        pollClosedAt: row.pollClosedAt,
      },
      now,
    );
    const pollRef: PollRef = { ...postRef, pollOpen: isOpen };
    if (!can(actor, 'pollVotes.cast', pollRef)) {
      if (!canVote(feedActor)) {
        throw forbidden('vote_not_allowed', feedErrorLabels.vote_not_allowed);
      }
      if (!isOpen) {
        throw new HttpError(409, 'poll_closed', feedErrorLabels.poll_closed);
      }
      throw forbidden('vote_not_allowed', feedErrorLabels.vote_not_allowed);
    }

    await deletePollVotesForUser(tx, row.id, actor.userId);
    return buildPollDetail(tx, actor, row, postRef, now);
  });
}

/**
 * `POST /posts/:id/close` (M8-D11, M8-D15): closes a poll immediately (author coach, management
 * or admin). Idempotent when already closed; writes `post.close_poll` audit row in the same
 * transaction (without the post body).
 */
export async function closePollAs(
  deps: PostsDeps,
  actor: Actor,
  postId: string,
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
    if (!can(actor, 'posts.closePoll', postRef)) throw forbidden();

    if (row.type !== 'poll') {
      throw new HttpError(400, 'validation_failed', 'Esta publicação não é uma enquete.');
    }

    if (row.pollClosedAt === null) {
      await updatePost(tx, row.id, { pollClosedAt: now, updatedAt: now });
      await recordAudit(tx, {
        actor,
        action: 'post.close_poll',
        entity: ENTITY,
        entityId: row.id,
        before: { title: row.title, pollClosedAt: null },
        after: { title: row.title, pollClosedAt: now.toISOString() },
        keyFields: ['title'],
        ip: meta.ip,
      });
    }

    const updated = await findReachablePostById(tx, feedActor, row.id);
    if (!updated) throw postNotFound();
    return buildPostDetail(tx, actor, updated, postRef, now);
  });
}
