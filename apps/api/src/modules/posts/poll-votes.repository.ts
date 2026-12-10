import { and, asc, count, countDistinct, eq } from 'drizzle-orm';
import { people, pollOptions, pollVotes, users } from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

export interface PollVoteInsertRow {
  optionId: string;
  userId: string;
  postId: string;
  votedAt: Date;
}

export interface PollVoteVoterRow {
  optionId: string;
  userId: string;
  voterName: string;
}

export async function deletePollVotesForUser(
  tx: DbTransaction,
  postId: string,
  userId: string,
): Promise<void> {
  await tx.delete(pollVotes).where(and(eq(pollVotes.postId, postId), eq(pollVotes.userId, userId)));
}

export async function insertPollVotes(
  tx: DbTransaction,
  rows: readonly PollVoteInsertRow[],
): Promise<void> {
  if (rows.length === 0) return;
  await tx.insert(pollVotes).values([...rows]);
}

export async function findUserPollVoteOptionIds(
  db: DbExecutor,
  postId: string,
  userId: string,
): Promise<string[]> {
  const rows = await db
    .select({ optionId: pollVotes.optionId })
    .from(pollVotes)
    .innerJoin(pollOptions, eq(pollOptions.id, pollVotes.optionId))
    .where(and(eq(pollVotes.postId, postId), eq(pollVotes.userId, userId)))
    .orderBy(asc(pollOptions.position));
  return rows.map((r) => r.optionId);
}

export async function findPollVoteCountsByOption(
  db: DbExecutor,
  postId: string,
): Promise<{ countsByOption: Map<string, number>; totalVoters: number }> {
  const [optionRows, voterRows] = await Promise.all([
    db
      .select({ optionId: pollVotes.optionId, total: count() })
      .from(pollVotes)
      .where(eq(pollVotes.postId, postId))
      .groupBy(pollVotes.optionId),
    db
      .select({ total: countDistinct(pollVotes.userId) })
      .from(pollVotes)
      .where(eq(pollVotes.postId, postId)),
  ]);

  return {
    countsByOption: new Map(optionRows.map((r) => [r.optionId, r.total])),
    totalVoters: voterRows[0]?.total ?? 0,
  };
}

/**
 * Loads all voters per option for a poll (M8-D11).
 * Intentionally does NOT filter by audience membership or soft-deleted people: a vote survives
 * the voter leaving the audience.
 */
export async function findPollVotersByOption(
  db: DbExecutor,
  postId: string,
): Promise<PollVoteVoterRow[]> {
  return db
    .select({
      optionId: pollVotes.optionId,
      userId: pollVotes.userId,
      voterName: people.fullName,
    })
    .from(pollVotes)
    .innerJoin(users, eq(users.id, pollVotes.userId))
    .innerJoin(people, eq(people.id, users.personId))
    .where(eq(pollVotes.postId, postId))
    .orderBy(asc(people.fullName), asc(pollVotes.userId));
}
