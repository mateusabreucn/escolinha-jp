import type { PostTarget } from '@escolinha/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { errorOf, feedbackFixtures } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athletes,
  auditLogs,
  groupMembers,
  pollOptions,
  pollVotes,
  posts,
  postTargets,
} from '../../db/schema/index.js';

// Poll votes, close, results and voter-name visibility API (M8 spec §4.1, §5, M8-D11, M8-D15, task M8-11).

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

/** 12:00 in Rio Verde on Thu 10 December 2026. */
const BASE_NOW = new Date('2026-12-10T15:00:00.000Z');
const FUTURE = new Date('2026-12-20T15:00:00.000Z');
const LATER_FUTURE = '2026-12-25T15:00:00.000Z';
let currentNow = new Date(BASE_NOW);
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

const f = feedbackFixtures(db, () => app, 'poll-votes');
const { call, caller, athleteCaller, guardianOf, createGroup, addMember } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({
    config: testConfig(database.url),
    db: connection.db,
    now: () => currentNow,
  });
});

beforeEach(async () => {
  currentNow = new Date(BASE_NOW);
  await db().delete(pollVotes);
  await db().delete(pollOptions);
  await db().delete(postTargets);
  await db().delete(posts);
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

async function createPollRow(
  authorUserId: string,
  targets: readonly PostTarget[],
  options: {
    title?: string;
    body?: string | null;
    multiple?: boolean;
    closesAt?: Date | null;
    closedAt?: Date | null;
    deletedAt?: Date | null;
    deletedBy?: string | null;
    labels?: readonly string[];
  } = {},
): Promise<{ postId: string; optionIds: string[] }> {
  const [row] = await db()
    .insert(posts)
    .values({
      type: 'poll',
      title: options.title ?? 'Enquete do treino',
      body: options.body ?? 'Corpo confidencial da enquete',
      authorUserId,
      pollMultiple: options.multiple ?? false,
      pollClosesAt: options.closesAt ?? null,
      pollClosedAt: options.closedAt ?? null,
      deletedAt: options.deletedAt ?? null,
      deletedBy: options.deletedBy ?? null,
      createdAt: BASE_NOW,
      updatedAt: BASE_NOW,
    })
    .returning({ id: posts.id });
  const postId = row!.id;

  if (targets.length > 0) {
    await db()
      .insert(postTargets)
      .values(
        targets.map((t) => ({
          postId,
          kind: t.kind,
          role: t.kind === 'role' ? t.role : null,
          groupId: t.kind === 'group' ? t.groupId : null,
          athleteId: t.kind === 'athlete' ? t.athleteId : null,
        })),
      );
  }

  const labels = options.labels ?? ['Manhã', 'Tarde', 'Noite'];
  const inserted = await db()
    .insert(pollOptions)
    .values(labels.map((label, position) => ({ postId, position, label })))
    .returning({ id: pollOptions.id, position: pollOptions.position });

  inserted.sort((a, b) => a.position - b.position);
  return { postId, optionIds: inserted.map((o) => o.id) };
}

async function createNoticeRow(
  authorUserId: string,
  targets: readonly PostTarget[],
): Promise<string> {
  const [row] = await db()
    .insert(posts)
    .values({
      type: 'notice',
      title: 'Aviso simples',
      body: 'Conteúdo do aviso',
      authorUserId,
      createdAt: BASE_NOW,
      updatedAt: BASE_NOW,
    })
    .returning({ id: posts.id });
  const postId = row!.id;
  await db()
    .insert(postTargets)
    .values(
      targets.map((t) => ({
        postId,
        kind: t.kind,
        role: t.kind === 'role' ? t.role : null,
        groupId: t.kind === 'group' ? t.groupId : null,
        athleteId: t.kind === 'athlete' ? t.athleteId : null,
      })),
    );
  return postId;
}

async function postAuditsFor(postId: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'post'), eq(auditLogs.entityId, postId)))
    .orderBy(desc(auditLogs.id));
}

interface PollVoter {
  userId: string;
  name: string;
}

interface PollOptionView {
  id: string;
  position: number;
  label: string;
  voteCount: number | null;
  voters?: PollVoter[];
}

interface PollDetailView {
  view: 'full' | 'reader';
  multiple: boolean;
  closesAt: string | null;
  closedAt: string | null;
  isOpen: boolean;
  hasVotes: boolean;
  myOptionIds: string[];
  canVote: boolean;
  canClose: boolean;
  totalVoters: number | null;
  options: PollOptionView[];
}

interface PostDetailWithPoll {
  id: string;
  poll: PollDetailView | null;
}

describe('Poll votes API — authentication (401)', () => {
  it('rejects PUT /vote, DELETE /vote and POST /close without a session and leaves DB unchanged', async () => {
    const routes: Array<{ method: string; url: string; payload?: object }> = [
      { method: 'PUT', url: `/api/posts/${UNKNOWN}/vote`, payload: { optionIds: [UNKNOWN] } },
      { method: 'DELETE', url: `/api/posts/${UNKNOWN}/vote` },
      { method: 'POST', url: `/api/posts/${UNKNOWN}/close` },
    ];

    for (const route of routes) {
      const response = await call(route.method, route.url, null, route.payload);
      expect(response.statusCode, `${route.method} ${route.url}`).toBe(401);
    }

    expect(await db().select().from(pollVotes)).toHaveLength(0);
  });
});

describe('Poll votes API — denied access (404 outside audience, 403 ineligible / non-author)', () => {
  it('returns 404 outside the audience (another family, inactive athlete, deleted post) with DB unchanged', async () => {
    const staff = await caller(['management']);
    const athleteA = await athleteCaller();
    const guardianA = await guardianOf(athleteA.athleteId);
    const athleteB = await athleteCaller();
    const inactiveAthlete = await athleteCaller();
    await db()
      .update(athletes)
      .set({ status: 'inactive' })
      .where(eq(athletes.id, inactiveAthlete.athleteId));

    const pollForB = await createPollRow(staff.userId, [
      { kind: 'athlete', athleteId: athleteB.athleteId },
    ]);
    const pollForInactive = await createPollRow(staff.userId, [
      { kind: 'athlete', athleteId: inactiveAthlete.athleteId },
    ]);
    const deletedPoll = await createPollRow(staff.userId, [{ kind: 'everyone' }], {
      deletedAt: BASE_NOW,
      deletedBy: staff.userId,
    });

    // Guardian of athlete A cannot touch poll for athlete B.
    expect(
      (
        await call('PUT', `/api/posts/${pollForB.postId}/vote`, guardianA, {
          optionIds: [pollForB.optionIds[0]],
        })
      ).statusCode,
    ).toBe(404);
    expect((await call('DELETE', `/api/posts/${pollForB.postId}/vote`, guardianA)).statusCode).toBe(
      404,
    );
    expect((await call('POST', `/api/posts/${pollForB.postId}/close`, guardianA)).statusCode).toBe(
      404,
    );

    // Inactive athlete cannot reach or vote on a poll aimed at them.
    expect(
      (
        await call('PUT', `/api/posts/${pollForInactive.postId}/vote`, inactiveAthlete, {
          optionIds: [pollForInactive.optionIds[0]],
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await call('DELETE', `/api/posts/${pollForInactive.postId}/vote`, inactiveAthlete))
        .statusCode,
    ).toBe(404);

    // Deleted poll answers 404 even for staff and voters.
    expect(
      (
        await call('PUT', `/api/posts/${deletedPoll.postId}/vote`, athleteA, {
          optionIds: [deletedPoll.optionIds[0]],
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await call('DELETE', `/api/posts/${deletedPoll.postId}/vote`, athleteA)).statusCode,
    ).toBe(404);
    expect((await call('POST', `/api/posts/${deletedPoll.postId}/close`, staff)).statusCode).toBe(
      404,
    );

    expect(await db().select().from(pollVotes)).toHaveLength(0);
    const [bRow] = await db().select().from(posts).where(eq(posts.id, pollForB.postId));
    expect(bRow?.pollClosedAt).toBeNull();
  });

  it('refuses management-only and admin-only voters with 403 vote_not_allowed while allowing management+coach', async () => {
    const managementOnly = await caller(['management']);
    const adminOnly = await caller(['admin']);
    const managementCoach = await caller(['management', 'coach']);
    const poll = await createPollRow(managementOnly.userId, [{ kind: 'everyone' }]);
    const closedPoll = await createPollRow(managementOnly.userId, [{ kind: 'everyone' }], {
      closedAt: BASE_NOW,
    });

    for (const ineligible of [managementOnly, adminOnly]) {
      const putOpen = await call('PUT', `/api/posts/${poll.postId}/vote`, ineligible, {
        optionIds: [poll.optionIds[0]],
      });
      expect(putOpen.statusCode).toBe(403);
      expect(errorOf(putOpen).code).toBe('vote_not_allowed');

      const delOpen = await call('DELETE', `/api/posts/${poll.postId}/vote`, ineligible);
      expect(delOpen.statusCode).toBe(403);
      expect(errorOf(delOpen).code).toBe('vote_not_allowed');

      // Even on a closed poll, ineligible user gets 403 vote_not_allowed.
      const putClosed = await call('PUT', `/api/posts/${closedPoll.postId}/vote`, ineligible, {
        optionIds: [closedPoll.optionIds[0]],
      });
      expect(putClosed.statusCode).toBe(403);
      expect(errorOf(putClosed).code).toBe('vote_not_allowed');
    }

    expect(await db().select().from(pollVotes)).toHaveLength(0);

    // Dual-role management + coach CAN vote.
    const dualVote = await call('PUT', `/api/posts/${poll.postId}/vote`, managementCoach, {
      optionIds: [poll.optionIds[0]],
    });
    expect(dualVote.statusCode).toBe(200);
    expect(dualVote.json<PollDetailView>().myOptionIds).toEqual([poll.optionIds[0]]);
  });

  it('refuses POST /close for non-author coach and family with 403 and leaves DB unchanged', async () => {
    const authorCoach = await caller(['coach']);
    const otherCoach = await caller(['coach']);
    const athlete = await athleteCaller();
    const guardian = await guardianOf(athlete.athleteId);

    const poll = await createPollRow(authorCoach.userId, [{ kind: 'everyone' }]);

    for (const unauthorized of [otherCoach, athlete, guardian]) {
      const res = await call('POST', `/api/posts/${poll.postId}/close`, unauthorized);
      expect(res.statusCode).toBe(403);
    }

    const [row] = await db().select().from(posts).where(eq(posts.id, poll.postId));
    expect(row?.pollClosedAt).toBeNull();
    expect(await postAuditsFor(poll.postId)).toHaveLength(0);
  });

  it('refuses non-poll posts with 400 on PUT /vote, DELETE /vote and POST /close', async () => {
    const staff = await caller(['management']);
    const athlete = await athleteCaller();
    const noticeId = await createNoticeRow(staff.userId, [{ kind: 'everyone' }]);

    const putRes = await call('PUT', `/api/posts/${noticeId}/vote`, athlete, {
      optionIds: [UNKNOWN],
    });
    expect(putRes.statusCode).toBe(400);
    expect(errorOf(putRes).code).toBe('invalid_vote');

    const delRes = await call('DELETE', `/api/posts/${noticeId}/vote`, athlete);
    expect(delRes.statusCode).toBe(400);
    expect(errorOf(delRes).code).toBe('invalid_vote');

    const closeRes = await call('POST', `/api/posts/${noticeId}/close`, staff);
    expect(closeRes.statusCode).toBe(400);
  });
});

describe('Poll votes API — voting, multiple choice, cross-post option guard and withdrawal', () => {
  it('casts, replaces and withdraws votes on single-choice polls without auditing', async () => {
    const staff = await caller(['management']);
    const athlete = await athleteCaller();
    const poll = await createPollRow(staff.userId, [{ kind: 'everyone' }], { multiple: false });

    const first = await call('PUT', `/api/posts/${poll.postId}/vote`, athlete, {
      optionIds: [poll.optionIds[0]],
    });
    expect(first.statusCode).toBe(200);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.json<PollDetailView>().myOptionIds).toEqual([poll.optionIds[0]]);

    // Replacing vote on single-choice poll keeps exactly 1 row.
    const second = await call('PUT', `/api/posts/${poll.postId}/vote`, athlete, {
      optionIds: [poll.optionIds[1]],
    });
    expect(second.statusCode).toBe(200);
    expect(second.json<PollDetailView>().myOptionIds).toEqual([poll.optionIds[1]]);

    const rowsAfterReplace = await db()
      .select()
      .from(pollVotes)
      .where(and(eq(pollVotes.postId, poll.postId), eq(pollVotes.userId, athlete.userId)));
    expect(rowsAfterReplace).toHaveLength(1);
    expect(rowsAfterReplace[0]?.optionId).toBe(poll.optionIds[1]);

    // Selecting 2 options on a single-choice poll fails with 400 invalid_vote and leaves DB unchanged.
    const twoOpts = await call('PUT', `/api/posts/${poll.postId}/vote`, athlete, {
      optionIds: [poll.optionIds[0], poll.optionIds[1]],
    });
    expect(twoOpts.statusCode).toBe(400);
    expect(errorOf(twoOpts).code).toBe('invalid_vote');

    // Withdraw vote idempotently.
    const del1 = await call('DELETE', `/api/posts/${poll.postId}/vote`, athlete);
    expect(del1.statusCode).toBe(200);
    expect(del1.json<PollDetailView>().myOptionIds).toEqual([]);
    expect(del1.json<PollDetailView>().totalVoters).toBeNull();

    const del2 = await call('DELETE', `/api/posts/${poll.postId}/vote`, athlete);
    expect(del2.statusCode).toBe(200);
    expect(del2.json<PollDetailView>().myOptionIds).toEqual([]);

    expect(
      await db()
        .select()
        .from(pollVotes)
        .where(and(eq(pollVotes.postId, poll.postId), eq(pollVotes.userId, athlete.userId))),
    ).toHaveLength(0);

    // Votes are not audited (M8-D15).
    expect(await postAuditsFor(poll.postId)).toHaveLength(0);
  });

  it('replaces the previous vote set on multiple-choice polls and separates athlete and guardian votes', async () => {
    const staff = await caller(['management']);
    const athlete = await athleteCaller();
    const guardian = await guardianOf(athlete.athleteId);
    const poll = await createPollRow(staff.userId, [{ kind: 'everyone' }], { multiple: true });

    const first = await call('PUT', `/api/posts/${poll.postId}/vote`, athlete, {
      optionIds: [poll.optionIds[0], poll.optionIds[1]],
    });
    expect(first.statusCode).toBe(200);
    expect(first.json<PollDetailView>().myOptionIds).toEqual([
      poll.optionIds[0],
      poll.optionIds[1],
    ]);

    // Replace with a different subset.
    const replaced = await call('PUT', `/api/posts/${poll.postId}/vote`, athlete, {
      optionIds: [poll.optionIds[2]],
    });
    expect(replaced.statusCode).toBe(200);
    expect(replaced.json<PollDetailView>().myOptionIds).toEqual([poll.optionIds[2]]);

    // Guardian votes separately on the same poll -> 2 distinct voters.
    const guardianVote = await call('PUT', `/api/posts/${poll.postId}/vote`, guardian, {
      optionIds: [poll.optionIds[0], poll.optionIds[2]],
    });
    expect(guardianVote.statusCode).toBe(200);
    const body = guardianVote.json<PollDetailView>();
    expect(body.totalVoters).toBe(2);
    expect(body.options.map((o) => o.voteCount)).toEqual([1, 0, 2]);
  });

  it('refuses an option belonging to another post with 400 invalid_vote and leaves DB unchanged', async () => {
    const staff = await caller(['management']);
    const athlete = await athleteCaller();
    const pollA = await createPollRow(staff.userId, [{ kind: 'everyone' }], { multiple: true });
    const pollB = await createPollRow(staff.userId, [{ kind: 'everyone' }], { multiple: true });

    // Only foreign option.
    const foreignOnly = await call('PUT', `/api/posts/${pollA.postId}/vote`, athlete, {
      optionIds: [pollB.optionIds[0]],
    });
    expect(foreignOnly.statusCode).toBe(400);
    expect(errorOf(foreignOnly).code).toBe('invalid_vote');

    // Mixed own + foreign option.
    const mixed = await call('PUT', `/api/posts/${pollA.postId}/vote`, athlete, {
      optionIds: [pollA.optionIds[0], pollB.optionIds[0]],
    });
    expect(mixed.statusCode).toBe(400);
    expect(errorOf(mixed).code).toBe('invalid_vote');

    expect(await db().select().from(pollVotes)).toHaveLength(0);
  });
});

describe('Poll votes API — concurrency under post row lock', () => {
  it('leaves exactly one valid vote set when two concurrent PUT /vote requests run for the same user', async () => {
    const staff = await caller(['management']);
    const athlete = await athleteCaller();
    const singlePoll = await createPollRow(staff.userId, [{ kind: 'everyone' }], {
      multiple: false,
    });

    const [r1, r2] = await Promise.all([
      call('PUT', `/api/posts/${singlePoll.postId}/vote`, athlete, {
        optionIds: [singlePoll.optionIds[0]],
      }),
      call('PUT', `/api/posts/${singlePoll.postId}/vote`, athlete, {
        optionIds: [singlePoll.optionIds[1]],
      }),
    ]);
    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);

    const singleRows = await db()
      .select()
      .from(pollVotes)
      .where(and(eq(pollVotes.postId, singlePoll.postId), eq(pollVotes.userId, athlete.userId)));
    expect(singleRows).toHaveLength(1);
    expect([singlePoll.optionIds[0], singlePoll.optionIds[1]]).toContain(singleRows[0]?.optionId);

    // Same concurrency guarantee on a multiple-choice poll.
    const multiPoll = await createPollRow(staff.userId, [{ kind: 'everyone' }], {
      multiple: true,
    });
    const setA = [multiPoll.optionIds[0]!, multiPoll.optionIds[1]!];
    const setB = [multiPoll.optionIds[2]!];

    const [m1, m2] = await Promise.all([
      call('PUT', `/api/posts/${multiPoll.postId}/vote`, athlete, { optionIds: setA }),
      call('PUT', `/api/posts/${multiPoll.postId}/vote`, athlete, { optionIds: setB }),
    ]);
    expect(m1.statusCode).toBe(200);
    expect(m2.statusCode).toBe(200);

    const multiRows = await db()
      .select()
      .from(pollVotes)
      .where(and(eq(pollVotes.postId, multiPoll.postId), eq(pollVotes.userId, athlete.userId)));
    const savedIds = multiRows.map((r) => r.optionId).sort();
    const matchesA = JSON.stringify(savedIds) === JSON.stringify([...setA].sort());
    const matchesB = JSON.stringify(savedIds) === JSON.stringify([...setB].sort());
    expect(matchesA || matchesB).toBe(true);
  });
});

describe('Poll votes API — closing polls (pollClosesAt and POST /close)', () => {
  it('returns 409 poll_closed after pollClosesAt passes and leaves votes unchanged', async () => {
    const staff = await caller(['management']);
    const athlete = await athleteCaller();
    const poll = await createPollRow(staff.userId, [{ kind: 'everyone' }], {
      closesAt: FUTURE,
    });

    // Vote while open.
    expect(
      (
        await call('PUT', `/api/posts/${poll.postId}/vote`, athlete, {
          optionIds: [poll.optionIds[0]],
        })
      ).statusCode,
    ).toBe(200);

    // Advance clock to exact closing time -> poll is closed.
    currentNow = new Date(FUTURE);

    const voteAfter = await call('PUT', `/api/posts/${poll.postId}/vote`, athlete, {
      optionIds: [poll.optionIds[1]],
    });
    expect(voteAfter.statusCode).toBe(409);
    expect(errorOf(voteAfter).code).toBe('poll_closed');

    const withdrawAfter = await call('DELETE', `/api/posts/${poll.postId}/vote`, athlete);
    expect(withdrawAfter.statusCode).toBe(409);
    expect(errorOf(withdrawAfter).code).toBe('poll_closed');

    // Original vote unchanged.
    const rows = await db()
      .select()
      .from(pollVotes)
      .where(and(eq(pollVotes.postId, poll.postId), eq(pollVotes.userId, athlete.userId)));
    expect(rows.map((r) => r.optionId)).toEqual([poll.optionIds[0]]);
  });

  it('closes a poll via POST /close (author or staff), audits post.close_poll without body, and blocks further votes', async () => {
    const authorCoach = await caller(['coach']);
    const athlete = await athleteCaller();
    const poll = await createPollRow(authorCoach.userId, [{ kind: 'everyone' }], {
      title: 'Horário do treino',
      body: 'Texto secreto que não deve ir para auditoria',
    });

    expect(
      (
        await call('PUT', `/api/posts/${poll.postId}/vote`, athlete, {
          optionIds: [poll.optionIds[0]],
        })
      ).statusCode,
    ).toBe(200);

    const closeRes = await call('POST', `/api/posts/${poll.postId}/close`, authorCoach);
    expect(closeRes.statusCode).toBe(200);
    const closedDetail = closeRes.json<PostDetailWithPoll>();
    expect(closedDetail.poll?.isOpen).toBe(false);
    expect(closedDetail.poll?.closedAt).toBe(BASE_NOW.toISOString());

    const audits = await postAuditsFor(poll.postId);
    expect(audits).toHaveLength(1);
    expect(audits[0]?.action).toBe('post.close_poll');
    expect(JSON.stringify(audits[0]?.changes)).not.toContain('secreto');

    // Idempotent second close writes no duplicate audit row.
    const closeAgain = await call('POST', `/api/posts/${poll.postId}/close`, authorCoach);
    expect(closeAgain.statusCode).toBe(200);
    expect(await postAuditsFor(poll.postId)).toHaveLength(1);

    // Further votes and withdrawals return 409 poll_closed.
    const voteAfter = await call('PUT', `/api/posts/${poll.postId}/vote`, athlete, {
      optionIds: [poll.optionIds[1]],
    });
    expect(voteAfter.statusCode).toBe(409);
    expect(errorOf(voteAfter).code).toBe('poll_closed');

    const delAfter = await call('DELETE', `/api/posts/${poll.postId}/vote`, athlete);
    expect(delAfter.statusCode).toBe(409);
    expect(errorOf(delAfter).code).toBe('poll_closed');

    // List endpoint reflects pollOpen: false.
    const listRes = await call('GET', '/api/posts', athlete);
    expect(listRes.statusCode).toBe(200);
    const item = listRes
      .json<{ items: Array<{ id: string; pollOpen: boolean | null }> }>()
      .items.find((i) => i.id === poll.postId);
    expect(item?.pollOpen).toBe(false);
  });
});

describe('Poll votes API — results visibility, voter names and option lock', () => {
  it('enforces counts and voter-name visibility per role and poll state, omitting voters from reader responses', async () => {
    const management = await caller(['management']);
    const admin = await caller(['admin']);
    const authorCoach = await caller(['coach']);
    const otherCoach = await caller(['coach']);
    const voterAthlete = await athleteCaller();
    const nonVoterAthlete = await athleteCaller();
    const nonVoterGuardian = await guardianOf(nonVoterAthlete.athleteId);

    const poll = await createPollRow(authorCoach.userId, [{ kind: 'everyone' }]);

    // Cast one vote by voterAthlete.
    expect(
      (
        await call('PUT', `/api/posts/${poll.postId}/vote`, voterAthlete, {
          optionIds: [poll.optionIds[0]],
        })
      ).statusCode,
    ).toBe(200);

    // Open poll — non-voters (family and non-author coach): NO counts, NO voters field.
    for (const reader of [nonVoterAthlete, nonVoterGuardian, otherCoach]) {
      const res = await call('GET', `/api/posts/${poll.postId}`, reader);
      expect(res.statusCode).toBe(200);
      const pollBody = res.json<PostDetailWithPoll>().poll!;
      expect(pollBody.view).toBe('reader');
      expect(pollBody.totalVoters).toBeNull();
      expect(pollBody.myOptionIds).toEqual([]);
      expect(pollBody.canVote).toBe(true);
      expect(pollBody.canClose).toBe(false);
      for (const opt of pollBody.options) {
        expect(opt.voteCount).toBeNull();
        expect('voters' in opt).toBe(false);
      }
    }

    // Open poll — voter family member: sees counts, NEVER sees voters field.
    const voterGet = await call('GET', `/api/posts/${poll.postId}`, voterAthlete);
    expect(voterGet.statusCode).toBe(200);
    const voterPoll = voterGet.json<PostDetailWithPoll>().poll!;
    expect(voterPoll.view).toBe('reader');
    expect(voterPoll.totalVoters).toBe(1);
    expect(voterPoll.myOptionIds).toEqual([poll.optionIds[0]]);
    expect(voterPoll.options.map((o) => o.voteCount)).toEqual([1, 0, 0]);
    for (const opt of voterPoll.options) {
      expect('voters' in opt).toBe(false);
    }

    // Open poll — management, admin, author coach: view = 'full', see counts AND voter names.
    for (const manager of [management, admin, authorCoach]) {
      const res = await call('GET', `/api/posts/${poll.postId}`, manager);
      expect(res.statusCode).toBe(200);
      const pollBody = res.json<PostDetailWithPoll>().poll!;
      expect(pollBody.view).toBe('full');
      expect(pollBody.totalVoters).toBe(1);
      expect(pollBody.canClose).toBe(true);
      expect(pollBody.canVote).toBe(manager === authorCoach);
      expect(pollBody.options[0]?.voteCount).toBe(1);
      expect(pollBody.options[0]?.voters).toHaveLength(1);
      expect(pollBody.options[0]?.voters?.[0]?.userId).toBe(voterAthlete.userId);
      expect(pollBody.options[0]?.voters?.[0]?.name.length).toBeGreaterThan(0);
      expect(pollBody.options[1]?.voters).toEqual([]);
    }

    // Close the poll -> non-voters now see counts, STILL never see voters field.
    expect((await call('POST', `/api/posts/${poll.postId}/close`, management)).statusCode).toBe(
      200,
    );

    for (const reader of [nonVoterAthlete, nonVoterGuardian, otherCoach]) {
      const res = await call('GET', `/api/posts/${poll.postId}`, reader);
      expect(res.statusCode).toBe(200);
      const pollBody = res.json<PostDetailWithPoll>().poll!;
      expect(pollBody.view).toBe('reader');
      expect(pollBody.isOpen).toBe(false);
      expect(pollBody.canVote).toBe(false);
      expect(pollBody.totalVoters).toBe(1);
      expect(pollBody.options.map((o) => o.voteCount)).toEqual([1, 0, 0]);
      for (const opt of pollBody.options) {
        expect('voters' in opt).toBe(false);
      }
    }
  });

  it('keeps existing votes in counts and voter names after the voter leaves the audience', async () => {
    const staff = await caller(['management']);
    const coach = await caller(['coach']);
    const groupId = await createGroup(coach);
    const athlete = await athleteCaller();
    await addMember(groupId, athlete.athleteId);

    const poll = await createPollRow(coach.userId, [{ kind: 'group', groupId }]);

    expect(
      (
        await call('PUT', `/api/posts/${poll.postId}/vote`, athlete, {
          optionIds: [poll.optionIds[0]],
        })
      ).statusCode,
    ).toBe(200);

    // Athlete leaves the group (no longer in audience).
    await db()
      .update(groupMembers)
      .set({ leftAt: '2026-12-10' })
      .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.athleteId, athlete.athleteId)));

    // Athlete can no longer reach the poll, but their vote survives in results.
    expect((await call('GET', `/api/posts/${poll.postId}`, athlete)).statusCode).toBe(404);

    const staffRes = await call('GET', `/api/posts/${poll.postId}`, staff);
    expect(staffRes.statusCode).toBe(200);
    const staffPoll = staffRes.json<PostDetailWithPoll>().poll!;
    expect(staffPoll.totalVoters).toBe(1);
    expect(staffPoll.options[0]?.voteCount).toBe(1);
    expect(staffPoll.options[0]?.voters?.map((v) => v.userId)).toEqual([athlete.userId]);
  });

  it('locks pollOptions and pollMultiple after the first vote via PUT /vote while still allowing pollClosesAt edits', async () => {
    const staff = await caller(['management']);
    const athlete = await athleteCaller();
    const poll = await createPollRow(staff.userId, [{ kind: 'everyone' }], {
      multiple: false,
      closesAt: FUTURE,
    });

    expect(
      (
        await call('PUT', `/api/posts/${poll.postId}/vote`, athlete, {
          optionIds: [poll.optionIds[0]],
        })
      ).statusCode,
    ).toBe(200);

    const editOptions = await call('PATCH', `/api/posts/${poll.postId}`, staff, {
      pollOptions: ['A', 'B'],
    });
    expect(editOptions.statusCode).toBe(409);
    expect(errorOf(editOptions).code).toBe('poll_options_locked');

    const editMultiple = await call('PATCH', `/api/posts/${poll.postId}`, staff, {
      pollMultiple: true,
    });
    expect(editMultiple.statusCode).toBe(409);
    expect(errorOf(editMultiple).code).toBe('poll_options_locked');

    const editClosesAt = await call('PATCH', `/api/posts/${poll.postId}`, staff, {
      pollClosesAt: LATER_FUTURE,
    });
    expect(editClosesAt.statusCode).toBe(200);
    expect(editClosesAt.json<PostDetailWithPoll>().poll?.closesAt).toBe(LATER_FUTURE);
  });
});
