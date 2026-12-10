import type { PostTarget } from '@escolinha/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { feedbackFixtures } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { athletes, auditLogs, feedReads, posts, postTargets } from '../../db/schema/index.js';

// Feed unread count, seen mark and highlights API (M8 spec §5, M8-D12, M8-D13, task M8-12).

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

/** 12:00 in Rio Verde on Thu 10 December 2026. */
const BASE_NOW = new Date('2026-12-10T15:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
let currentNow = new Date(BASE_NOW);

const f = feedbackFixtures(db, () => app, 'feed-reads');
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
  await db().delete(feedReads);
  await db().delete(postTargets);
  await db().delete(posts);
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

function daysAgo(days: number): Date {
  return new Date(BASE_NOW.getTime() - days * DAY_MS);
}

async function createPostRow(
  authorUserId: string,
  targets: readonly PostTarget[],
  overrides: Partial<typeof posts.$inferInsert> = {},
): Promise<string> {
  const [row] = await db()
    .insert(posts)
    .values({
      type: 'notice',
      title: 'Aviso teste',
      body: 'Conteúdo do aviso',
      authorUserId,
      createdAt: BASE_NOW,
      updatedAt: BASE_NOW,
      ...overrides,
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
  return postId;
}

describe('Feed reads and highlights — authentication (401)', () => {
  it('rejects unread-count, seen and highlights without a session and leaves feed_reads unchanged', async () => {
    const routes: Array<{ method: string; url: string }> = [
      { method: 'GET', url: '/api/posts/unread-count' },
      { method: 'POST', url: '/api/posts/seen' },
      { method: 'GET', url: '/api/posts/highlights' },
    ];

    for (const route of routes) {
      const response = await call(route.method, route.url, null);
      expect(response.statusCode, `${route.method} ${route.url}`).toBe(401);
    }

    const rows = await db().select().from(feedReads);
    expect(rows).toHaveLength(0);
  });
});

describe('GET /api/posts/unread-count and POST /api/posts/seen (M8-D12)', () => {
  it('uses the 14-day fallback when the user has no feed_reads row (13d counted, 15d excluded)', async () => {
    const author = await caller(['management']);
    const reader = await athleteCaller();

    await createPostRow(author.userId, [{ kind: 'everyone' }], {
      title: 'Recente 13 dias',
      createdAt: daysAgo(13),
    });
    await createPostRow(author.userId, [{ kind: 'everyone' }], {
      title: 'Antigo 15 dias',
      createdAt: daysAgo(15),
    });

    const response = await call('GET', '/api/posts/unread-count', reader);
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({ count: 1 });
  });

  it('excludes own posts, soft-deleted posts, and unreachable posts across roles', async () => {
    const management = await caller(['management']);
    const coachA = await caller(['coach']);
    const coachB = await caller(['coach']);
    const groupA = await createGroup(coachA);
    const groupB = await createGroup(coachB);

    const athleteA = await athleteCaller();
    const athleteB = await athleteCaller();
    await addMember(groupA, athleteA.athleteId);
    await addMember(groupB, athleteB.athleteId);

    const guardianA = await guardianOf(athleteA.athleteId);

    const inactiveAthlete = await athleteCaller();
    await db()
      .update(athletes)
      .set({ status: 'inactive' })
      .where(eq(athletes.id, inactiveAthlete.athleteId));

    // 1. Everyone post by management (reachable by all non-authors).
    await createPostRow(management.userId, [{ kind: 'everyone' }], {
      title: 'Para todos',
      createdAt: daysAgo(1),
    });
    // 2. Soft-deleted everyone post (excluded for everyone).
    await createPostRow(management.userId, [{ kind: 'everyone' }], {
      title: 'Excluído',
      createdAt: daysAgo(1),
      deletedAt: BASE_NOW,
      deletedBy: management.userId,
    });
    // 3. Post aimed at athlete B only (unreachable by guardianA, coachA, inactiveAthlete).
    await createPostRow(management.userId, [{ kind: 'athlete', athleteId: athleteB.athleteId }], {
      title: 'Só atleta B',
      createdAt: daysAgo(1),
    });
    // 4. Post aimed at role athlete (unreachable by inactiveAthlete and coachA).
    await createPostRow(management.userId, [{ kind: 'role', role: 'athlete' }], {
      title: 'Só atletas',
      createdAt: daysAgo(1),
    });
    // 5. Post aimed at group B (unreachable by coachA and guardianA).
    await createPostRow(management.userId, [{ kind: 'group', groupId: groupB }], {
      title: 'Só grupo B',
      createdAt: daysAgo(1),
    });
    // 6. Own post by coachA aimed at group A (excluded from coachA's own unread count).
    await createPostRow(coachA.userId, [{ kind: 'group', groupId: groupA }], {
      title: 'Do treinador A',
      createdAt: daysAgo(1),
    });

    // Management authored posts 1–5; only coachA's post (6) is unread for management.
    const mgmtRes = await call('GET', '/api/posts/unread-count', management);
    expect(mgmtRes.statusCode).toBe(200);
    expect(mgmtRes.json()).toEqual({ count: 1 });

    // Guardian of athlete A reaches: everyone (1) and groupA (6) = 2.
    // Must NOT count deleted (2), athleteB (3), role athlete (4), or groupB (5).
    const guardianRes = await call('GET', '/api/posts/unread-count', guardianA);
    expect(guardianRes.statusCode).toBe(200);
    expect(guardianRes.json()).toEqual({ count: 2 });

    // Inactive athlete reaches only everyone (1); must NOT count role athlete (4).
    const inactiveRes = await call('GET', '/api/posts/unread-count', inactiveAthlete);
    expect(inactiveRes.statusCode).toBe(200);
    expect(inactiveRes.json()).toEqual({ count: 1 });

    // Coach A reaches everyone (1) and own post (6, excluded as author); must NOT count groupB (5).
    const coachARes = await call('GET', '/api/posts/unread-count', coachA);
    expect(coachARes.statusCode).toBe(200);
    expect(coachARes.json()).toEqual({ count: 1 });
  });

  it('POST /posts/seen resets unread count to 0, updates GET /posts seenAt, writes no audit row, and counts newer posts again', async () => {
    const author = await caller(['management']);
    const reader = await athleteCaller();

    await createPostRow(author.userId, [{ kind: 'everyone' }], {
      title: 'Antes do seen',
      createdAt: daysAgo(1),
    });

    // Before seen: count = 1, GET /posts seenAt = null.
    const beforeCount = await call('GET', '/api/posts/unread-count', reader);
    expect(beforeCount.statusCode).toBe(200);
    expect(beforeCount.json()).toEqual({ count: 1 });

    const beforeList = await call('GET', '/api/posts', reader);
    expect(beforeList.statusCode).toBe(200);
    expect(beforeList.json<{ seenAt: string | null }>().seenAt).toBeNull();

    const auditCountBefore = (await db().select().from(auditLogs)).length;

    // Mark seen at BASE_NOW.
    const seenRes = await call('POST', '/api/posts/seen', reader);
    expect(seenRes.statusCode).toBe(204);
    expect(seenRes.headers['cache-control']).toBe('no-store');

    // No audit log row written (M8-D12 / M8-D15).
    const auditCountAfter = (await db().select().from(auditLogs)).length;
    expect(auditCountAfter).toBe(auditCountBefore);

    // Count is now 0, and GET /posts reflects seenAt = BASE_NOW.
    const afterCount = await call('GET', '/api/posts/unread-count', reader);
    expect(afterCount.statusCode).toBe(200);
    expect(afterCount.json()).toEqual({ count: 0 });

    const afterList = await call('GET', '/api/posts', reader);
    expect(afterList.statusCode).toBe(200);
    expect(afterList.json<{ seenAt: string | null }>().seenAt).toBe(BASE_NOW.toISOString());

    // A post created strictly after seen_at counts again.
    const later = new Date(BASE_NOW.getTime() + 60_000);
    await createPostRow(author.userId, [{ kind: 'everyone' }], {
      title: 'Depois do seen',
      createdAt: later,
    });

    currentNow = new Date(BASE_NOW.getTime() + 120_000);
    const laterCount = await call('GET', '/api/posts/unread-count', reader);
    expect(laterCount.statusCode).toBe(200);
    expect(laterCount.json()).toEqual({ count: 1 });

    // Upsert on a second POST /posts/seen advances seen_at and resets count to 0 again.
    const seenAgain = await call('POST', '/api/posts/seen', reader);
    expect(seenAgain.statusCode).toBe(204);

    const resetCount = await call('GET', '/api/posts/unread-count', reader);
    expect(resetCount.statusCode).toBe(200);
    expect(resetCount.json()).toEqual({ count: 0 });
  });

  it("POST /posts/seen only updates the caller's own feed_reads row and does not affect another user", async () => {
    const author = await caller(['management']);
    const readerA = await athleteCaller();
    const readerB = await athleteCaller();

    await createPostRow(author.userId, [{ kind: 'everyone' }], {
      title: 'Novo aviso',
      createdAt: daysAgo(1),
    });

    const seenA = await call('POST', '/api/posts/seen', readerA);
    expect(seenA.statusCode).toBe(204);

    const countA = await call('GET', '/api/posts/unread-count', readerA);
    expect(countA.statusCode).toBe(200);
    expect(countA.json()).toEqual({ count: 0 });

    const countB = await call('GET', '/api/posts/unread-count', readerB);
    expect(countB.statusCode).toBe(200);
    expect(countB.json()).toEqual({ count: 1 });
  });
});

describe('GET /api/posts/highlights (M8-D13)', () => {
  it('returns at most 3 reachable pinned or important posts from the last 30 days, pinned newest-first then important newest-first', async () => {
    const author = await caller(['management']);
    const reader = await athleteCaller();

    const olderPinned = await createPostRow(author.userId, [{ kind: 'everyone' }], {
      title: 'Fixado mais antigo',
      pinnedAt: daysAgo(5),
      pinnedBy: author.userId,
      createdAt: daysAgo(10),
    });
    const newerPinned = await createPostRow(author.userId, [{ kind: 'everyone' }], {
      title: 'Fixado mais novo',
      pinnedAt: daysAgo(1),
      pinnedBy: author.userId,
      createdAt: daysAgo(8),
    });
    const newerImportant = await createPostRow(author.userId, [{ kind: 'everyone' }], {
      title: 'Importante mais novo',
      important: true,
      createdAt: daysAgo(2),
    });
    await createPostRow(author.userId, [{ kind: 'everyone' }], {
      title: 'Importante quarto (fora do limite de 3)',
      important: true,
      createdAt: daysAgo(4),
    });

    const response = await call('GET', '/api/posts/highlights', reader);
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');

    const body = response.json<{ items: Array<{ id: string; targets?: unknown }> }>();
    expect(body.items.map((item) => item.id)).toEqual([newerPinned, olderPinned, newerImportant]);
    for (const item of body.items) {
      expect(item).not.toHaveProperty('targets');
    }
  });

  it('excludes posts older than 30 days, non-pinned non-important posts, deleted posts, and unreachable posts', async () => {
    const management = await caller(['management']);
    const coachA = await caller(['coach']);
    const coachB = await caller(['coach']);
    const groupB = await createGroup(coachB);

    const athleteA = await athleteCaller();
    const athleteB = await athleteCaller();
    await addMember(groupB, athleteB.athleteId);

    const guardianA = await guardianOf(athleteA.athleteId);

    const inactiveAthlete = await athleteCaller();
    await db()
      .update(athletes)
      .set({ status: 'inactive' })
      .where(eq(athletes.id, inactiveAthlete.athleteId));

    // Eligible highlight (within 30 days, important, everyone).
    const eligible = await createPostRow(management.userId, [{ kind: 'everyone' }], {
      title: 'Destaque válido',
      important: true,
      createdAt: daysAgo(29),
    });
    // Excluded: 31 days old pinned + important.
    await createPostRow(management.userId, [{ kind: 'everyone' }], {
      title: 'Antigo 31 dias',
      important: true,
      pinnedAt: daysAgo(1),
      pinnedBy: management.userId,
      createdAt: daysAgo(31),
    });
    // Excluded: neither pinned nor important.
    await createPostRow(management.userId, [{ kind: 'everyone' }], {
      title: 'Comum',
      important: false,
      createdAt: daysAgo(1),
    });
    // Excluded: soft-deleted important post.
    await createPostRow(management.userId, [{ kind: 'everyone' }], {
      title: 'Excluído importante',
      important: true,
      createdAt: daysAgo(1),
      deletedAt: BASE_NOW,
      deletedBy: management.userId,
    });
    // Unreachable for guardianA, coachA, inactiveAthlete: aimed at athleteB.
    await createPostRow(management.userId, [{ kind: 'athlete', athleteId: athleteB.athleteId }], {
      title: 'Importante atleta B',
      important: true,
      createdAt: daysAgo(1),
    });
    // Unreachable for inactiveAthlete and coachA: aimed at role athlete.
    await createPostRow(management.userId, [{ kind: 'role', role: 'athlete' }], {
      title: 'Importante atletas',
      important: true,
      createdAt: daysAgo(1),
    });
    // Unreachable for coachA and guardianA: aimed at groupB.
    await createPostRow(management.userId, [{ kind: 'group', groupId: groupB }], {
      title: 'Importante grupo B',
      important: true,
      createdAt: daysAgo(1),
    });

    for (const [label, who] of [
      ['guardianA', guardianA],
      ['inactiveAthlete', inactiveAthlete],
      ['coachA', coachA],
    ] as const) {
      const response = await call('GET', '/api/posts/highlights', who);
      expect(response.statusCode, label).toBe(200);
      const body = response.json<{ items: Array<{ id: string }> }>();
      expect(
        body.items.map((item) => item.id),
        label,
      ).toEqual([eligible]);
    }
  });
});
