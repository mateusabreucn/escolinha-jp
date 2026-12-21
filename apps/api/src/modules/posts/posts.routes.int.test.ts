import { postReaches, type FeedActor, type PostTarget } from '@escolinha/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorOf, feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  athletes,
  auditLogs,
  feedReads,
  groupCoaches,
  groupMembers,
  groups,
  people,
  pollOptions,
  pollVotes,
  posts,
  postTargets,
  userRoles,
} from '../../db/schema/index.js';

// Posts API (M8 spec §5, M8-D1..D4, D8, D12, D15, D24): create, edit, delete, pin,
// comments-open, list with SQL audience twin + cursor + seenAt, detail, and targets.

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

/** 12:00 in Rio Verde on Thu 10 December 2026. */
const NOW = new Date('2026-12-10T15:00:00.000Z');
const FUTURE = '2026-12-20T15:00:00.000Z';
const PAST = '2026-12-01T15:00:00.000Z';
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

const f = feedbackFixtures(db, () => app, 'posts');
const { call, caller, athleteCaller, guardianOf, createGroup, addMember } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({
    config: testConfig(database.url),
    db: connection.db,
    now: () => NOW,
  });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

async function latestAuditFor(postId: string) {
  const [row] = await db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'post'), eq(auditLogs.entityId, postId)))
    .orderBy(desc(auditLogs.id))
    .limit(1);
  return row;
}

async function allAuditActionsFor(postId: string): Promise<string[]> {
  const rows = await db()
    .select({ action: auditLogs.action })
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'post'), eq(auditLogs.entityId, postId)))
    .orderBy(auditLogs.id);
  return rows.map((r) => r.action);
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

describe('Posts API — authentication (401)', () => {
  it('rejects every posts route without a session', async () => {
    const routes: Array<{ method: string; url: string; payload?: object }> = [
      { method: 'GET', url: '/api/posts' },
      { method: 'GET', url: '/api/posts/targets' },
      {
        method: 'POST',
        url: '/api/posts',
        payload: {
          type: 'notice',
          title: 'Sem sessão',
          body: 'Corpo',
          targets: [{ kind: 'everyone' }],
        },
      },
      { method: 'GET', url: `/api/posts/${UNKNOWN}` },
      { method: 'PATCH', url: `/api/posts/${UNKNOWN}`, payload: { title: 'Editado' } },
      { method: 'DELETE', url: `/api/posts/${UNKNOWN}` },
      { method: 'POST', url: `/api/posts/${UNKNOWN}/pin` },
      { method: 'DELETE', url: `/api/posts/${UNKNOWN}/pin` },
      { method: 'POST', url: `/api/posts/${UNKNOWN}/comments-open` },
      { method: 'DELETE', url: `/api/posts/${UNKNOWN}/comments-open` },
    ];

    for (const route of routes) {
      const response = await call(route.method, route.url, null, route.payload);
      expect(response.statusCode, `${route.method} ${route.url}`).toBe(401);
    }
  });
});

describe('Posts API — SQL audience twin parity with postReaches (M8-D8)', () => {
  it('matches postReaches across every target kind × actor in both list and detail', async () => {
    const admin = await caller(['admin']);
    const management = await caller(['management']);
    const author = await caller(['coach']);
    const coachInGroup = await caller(['coach']);
    const coachOutOfGroup = await caller(['coach']);
    const exCoach = await caller(['coach']);

    const groupA = await createGroup(coachInGroup);
    const groupB = await createGroup(coachOutOfGroup);
    const inactiveGroup = await createGroup(coachInGroup);
    await db().update(groups).set({ active: false }).where(eq(groups.id, inactiveGroup));

    // exCoach keeps its coaches + group_coaches rows after the coach role is revoked (M5-D4).
    await db().insert(groupCoaches).values({ groupId: groupA, coachId: exCoach.coachId! });
    await db()
      .delete(userRoles)
      .where(and(eq(userRoles.userId, exCoach.userId), eq(userRoles.role, 'coach')));

    const athleteInGroup = await athleteCaller();
    const otherAthlete = await athleteCaller();
    await addMember(groupA, athleteInGroup.athleteId);
    await addMember(groupB, otherAthlete.athleteId);

    // Former member of groupA (left_at set) — must not reach groupA posts.
    const formerGroupMember = await athleteCaller();
    await db().insert(groupMembers).values({
      groupId: groupA,
      athleteId: formerGroupMember.athleteId,
      joinedAt: '2026-10-01',
      leftAt: '2026-11-15',
    });

    // Active member of a deactivated group — must not reach inactiveGroup posts.
    const memberOfInactiveGroup = await athleteCaller();
    await addMember(inactiveGroup, memberOfInactiveGroup.athleteId);

    const guardianOfMember = await guardianOf(athleteInGroup.athleteId);
    const guardianOfOther = await guardianOf(otherAthlete.athleteId);

    const inactiveAthlete = await athleteCaller();
    await addMember(groupA, inactiveAthlete.athleteId);
    await db()
      .update(athletes)
      .set({ status: 'inactive' })
      .where(eq(athletes.id, inactiveAthlete.athleteId));

    // Guardian whose only linked athlete is inactive — must not reach role guardian, groupA, or athlete.
    const guardianOfInactive = await guardianOf(inactiveAthlete.athleteId);

    const deletedPerson = await athleteCaller();
    await addMember(groupA, deletedPerson.athleteId);
    await db().insert(athleteGuardians).values({
      athleteId: athleteInGroup.athleteId,
      guardianPersonId: deletedPerson.personId,
      relationship: 'father',
    });
    await db().update(people).set({ deletedAt: NOW }).where(eq(people.id, deletedPerson.personId));

    const actors: Record<string, { who: Caller; feed: FeedActor }> = {
      admin: {
        who: admin,
        feed: {
          userId: admin.userId,
          roles: ['admin'],
          athleteIds: [],
          linkedAthleteIds: [],
          athleteGroupIds: [],
          coachedGroupIds: [],
          coachedAthleteIds: [],
        },
      },
      management: {
        who: management,
        feed: {
          userId: management.userId,
          roles: ['management'],
          athleteIds: [],
          linkedAthleteIds: [],
          athleteGroupIds: [],
          coachedGroupIds: [],
          coachedAthleteIds: [],
        },
      },
      author: {
        who: author,
        feed: {
          userId: author.userId,
          roles: ['coach'],
          athleteIds: [],
          linkedAthleteIds: [],
          athleteGroupIds: [],
          coachedGroupIds: [],
          coachedAthleteIds: [],
        },
      },
      coachInGroup: {
        who: coachInGroup,
        feed: {
          userId: coachInGroup.userId,
          roles: ['coach'],
          athleteIds: [],
          linkedAthleteIds: [],
          athleteGroupIds: [],
          coachedGroupIds: [groupA],
          coachedAthleteIds: [athleteInGroup.athleteId],
        },
      },
      coachOutOfGroup: {
        who: coachOutOfGroup,
        feed: {
          userId: coachOutOfGroup.userId,
          roles: ['coach'],
          athleteIds: [],
          linkedAthleteIds: [],
          athleteGroupIds: [],
          coachedGroupIds: [groupB],
          coachedAthleteIds: [otherAthlete.athleteId],
        },
      },
      exCoach: {
        who: exCoach,
        feed: {
          userId: exCoach.userId,
          roles: [],
          athleteIds: [],
          linkedAthleteIds: [],
          athleteGroupIds: [],
          coachedGroupIds: [groupA],
          coachedAthleteIds: [athleteInGroup.athleteId],
        },
      },
      athleteInGroup: {
        who: athleteInGroup,
        feed: {
          userId: athleteInGroup.userId,
          roles: [],
          athleteIds: [athleteInGroup.athleteId],
          linkedAthleteIds: [],
          athleteGroupIds: [groupA],
          coachedGroupIds: [],
          coachedAthleteIds: [],
        },
      },
      otherAthlete: {
        who: otherAthlete,
        feed: {
          userId: otherAthlete.userId,
          roles: [],
          athleteIds: [otherAthlete.athleteId],
          linkedAthleteIds: [],
          athleteGroupIds: [groupB],
          coachedGroupIds: [],
          coachedAthleteIds: [],
        },
      },
      guardianOfMember: {
        who: guardianOfMember,
        feed: {
          userId: guardianOfMember.userId,
          roles: [],
          athleteIds: [],
          linkedAthleteIds: [athleteInGroup.athleteId],
          athleteGroupIds: [groupA],
          coachedGroupIds: [],
          coachedAthleteIds: [],
        },
      },
      guardianOfOther: {
        who: guardianOfOther,
        feed: {
          userId: guardianOfOther.userId,
          roles: [],
          athleteIds: [],
          linkedAthleteIds: [otherAthlete.athleteId],
          athleteGroupIds: [groupB],
          coachedGroupIds: [],
          coachedAthleteIds: [],
        },
      },
      inactiveAthlete: {
        who: inactiveAthlete,
        feed: {
          userId: inactiveAthlete.userId,
          roles: [],
          athleteIds: [],
          linkedAthleteIds: [],
          athleteGroupIds: [],
          coachedGroupIds: [],
          coachedAthleteIds: [],
        },
      },
      formerGroupMember: {
        who: formerGroupMember,
        feed: {
          userId: formerGroupMember.userId,
          roles: [],
          athleteIds: [formerGroupMember.athleteId],
          linkedAthleteIds: [],
          athleteGroupIds: [],
          coachedGroupIds: [],
          coachedAthleteIds: [],
        },
      },
      memberOfInactiveGroup: {
        who: memberOfInactiveGroup,
        feed: {
          userId: memberOfInactiveGroup.userId,
          roles: [],
          athleteIds: [memberOfInactiveGroup.athleteId],
          linkedAthleteIds: [],
          athleteGroupIds: [],
          coachedGroupIds: [],
          coachedAthleteIds: [],
        },
      },
      guardianOfInactive: {
        who: guardianOfInactive,
        feed: {
          userId: guardianOfInactive.userId,
          roles: [],
          athleteIds: [],
          linkedAthleteIds: [],
          athleteGroupIds: [],
          coachedGroupIds: [],
          coachedAthleteIds: [],
        },
      },
      deletedPerson: {
        who: deletedPerson,
        feed: {
          userId: deletedPerson.userId,
          roles: [],
          personDeleted: true,
          athleteIds: [deletedPerson.athleteId],
          linkedAthleteIds: [athleteInGroup.athleteId],
          athleteGroupIds: [groupA],
          coachedGroupIds: [],
          coachedAthleteIds: [],
        },
      },
    };

    const cases: Array<{
      name: string;
      targets: PostTarget[];
      deletedAt: Date | null;
      postId: string;
    }> = [
      {
        name: 'everyone',
        targets: [{ kind: 'everyone' }],
        deletedAt: null,
        postId: await createPostRow(author.userId, [{ kind: 'everyone' }], { title: 'Para todos' }),
      },
      {
        name: 'role coach',
        targets: [{ kind: 'role', role: 'coach' }],
        deletedAt: null,
        postId: await createPostRow(author.userId, [{ kind: 'role', role: 'coach' }], {
          title: 'Para treinadores',
        }),
      },
      {
        name: 'role athlete',
        targets: [{ kind: 'role', role: 'athlete' }],
        deletedAt: null,
        postId: await createPostRow(author.userId, [{ kind: 'role', role: 'athlete' }], {
          title: 'Para atletas',
        }),
      },
      {
        name: 'role guardian',
        targets: [{ kind: 'role', role: 'guardian' }],
        deletedAt: null,
        postId: await createPostRow(author.userId, [{ kind: 'role', role: 'guardian' }], {
          title: 'Para responsáveis',
        }),
      },
      {
        name: 'group A',
        targets: [{ kind: 'group', groupId: groupA }],
        deletedAt: null,
        postId: await createPostRow(author.userId, [{ kind: 'group', groupId: groupA }], {
          title: 'Para grupo A',
        }),
      },
      {
        name: 'inactive group',
        targets: [{ kind: 'group', groupId: inactiveGroup }],
        deletedAt: null,
        postId: await createPostRow(author.userId, [{ kind: 'group', groupId: inactiveGroup }], {
          title: 'Para grupo inativo',
        }),
      },
      {
        name: 'athlete 1',
        targets: [{ kind: 'athlete', athleteId: athleteInGroup.athleteId }],
        deletedAt: null,
        postId: await createPostRow(
          author.userId,
          [{ kind: 'athlete', athleteId: athleteInGroup.athleteId }],
          { title: 'Para atleta 1' },
        ),
      },
      {
        name: 'multi-target union (group B + athlete 1)',
        targets: [
          { kind: 'group', groupId: groupB },
          { kind: 'athlete', athleteId: athleteInGroup.athleteId },
        ],
        deletedAt: null,
        postId: await createPostRow(
          author.userId,
          [
            { kind: 'group', groupId: groupB },
            { kind: 'athlete', athleteId: athleteInGroup.athleteId },
          ],
          { title: 'União' },
        ),
      },
      {
        name: 'deleted post',
        targets: [{ kind: 'everyone' }],
        deletedAt: NOW,
        postId: await createPostRow(author.userId, [{ kind: 'everyone' }], {
          title: 'Excluído',
          deletedAt: NOW,
          deletedBy: admin.userId,
        }),
      },
    ];

    for (const [actorName, { who, feed }] of Object.entries(actors)) {
      const listRes = await call('GET', '/api/posts', who);
      expect(listRes.statusCode, `list for ${actorName}`).toBe(200);
      const listedIds = new Set(
        listRes.json<{ items: { id: string }[] }>().items.map((item) => item.id),
      );

      for (const c of cases) {
        const expected = postReaches(feed, {
          authorUserId: author.userId,
          deletedAt: c.deletedAt,
          targets: c.targets,
        });
        expect(listedIds.has(c.postId), `list ${actorName} × ${c.name}`).toBe(expected);

        const detailRes = await call('GET', `/api/posts/${c.postId}`, who);
        expect(detailRes.statusCode, `detail ${actorName} × ${c.name}`).toBe(expected ? 200 : 404);
      }
    }

    // Explicit check from DEV-263 review note: active athlete reads role athlete, inactive gets 404.
    const roleAthletePost = cases.find((c) => c.name === 'role athlete')!;
    expect(
      (await call('GET', `/api/posts/${roleAthletePost.postId}`, athleteInGroup)).statusCode,
    ).toBe(200);
    expect(
      (await call('GET', `/api/posts/${roleAthletePost.postId}`, inactiveAthlete)).statusCode,
    ).toBe(404);

    // Explicit check: guardian of athlete B gets 404 on post for athlete A.
    const athlete1Post = cases.find((c) => c.name === 'athlete 1')!;
    expect(
      (await call('GET', `/api/posts/${athlete1Post.postId}`, guardianOfOther)).statusCode,
    ).toBe(404);
  });
});

describe('Posts API — create, coach scope, public guard, validation and targets', () => {
  it('staff creates a notice and a poll, audits without body, and hides targets from non-staff readers', async () => {
    const staff = await caller(['management']);
    const reader = await athleteCaller();

    const createRes = await call('POST', '/api/posts', staff, {
      type: 'notice',
      title: 'Treino de sábado',
      body: 'Tragam **água** e protetor solar.',
      important: true,
      targets: [{ kind: 'everyone' }],
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json<{
      id: string;
      type: string;
      title: string;
      body: string;
      important: boolean;
      targets: { kind: string }[] | null;
      images: unknown[];
      likeCount: number;
      liked: boolean;
      commentCount: number;
      poll: unknown;
    }>();
    expect(created.type).toBe('notice');
    expect(created.title).toBe('Treino de sábado');
    expect(created.body).toBe('Tragam **água** e protetor solar.');
    expect(created.important).toBe(true);
    expect(created.targets).toEqual([{ kind: 'everyone' }]);
    expect(created.images).toEqual([]);
    expect(created.likeCount).toBe(0);
    expect(created.liked).toBe(false);
    expect(created.commentCount).toBe(0);
    expect(created.poll).toBeNull();

    // Audit row exists with action post.create and NEVER contains the post body text.
    const audit = await latestAuditFor(created.id);
    expect(audit?.action).toBe('post.create');
    expect(JSON.stringify(audit?.changes)).not.toContain('Tragam');

    // Non-staff non-author reader gets targets: null on detail.
    const readerDetail = await call('GET', `/api/posts/${created.id}`, reader);
    expect(readerDetail.statusCode).toBe(200);
    expect(readerDetail.json<{ targets: unknown }>().targets).toBeNull();

    // Poll creation without body works and stores ordered options.
    const pollRes = await call('POST', '/api/posts', staff, {
      type: 'poll',
      title: 'Melhor horário?',
      targets: [{ kind: 'everyone' }],
      pollOptions: ['Manhã', 'Tarde'],
      pollMultiple: true,
      pollClosesAt: FUTURE,
    });
    expect(pollRes.statusCode).toBe(201);
    const pollBody = pollRes.json<{
      body: string | null;
      poll: { multiple: boolean; options: { label: string; position: number }[] };
    }>();
    expect(pollBody.body).toBeNull();
    expect(pollBody.poll.multiple).toBe(true);
    expect(pollBody.poll.options.map((o) => o.label)).toEqual(['Manhã', 'Tarde']);
  });

  it('allows management to create a public post for everyone and refuses coach with 403 public_not_allowed', async () => {
    const staff = await caller(['management']);
    const coach = await caller(['coach']);
    const ownGroup = await createGroup(coach);

    const staffRes = await call('POST', '/api/posts', staff, {
      type: 'news',
      title: 'Público staff',
      body: 'Corpo',
      isPublic: true,
      targets: [{ kind: 'everyone' }],
    });
    expect(staffRes.statusCode).toBe(201);
    expect(staffRes.json<{ isPublic: boolean }>().isPublic).toBe(true);

    const beforeCoachCount = (await db().select({ id: posts.id }).from(posts)).length;

    const coachRes = await call('POST', '/api/posts', coach, {
      type: 'news',
      title: 'Público coach',
      body: 'Corpo',
      isPublic: true,
      targets: [{ kind: 'group', groupId: ownGroup }],
    });
    expect(coachRes.statusCode).toBe(403);
    expect(errorOf(coachRes).code).toBe('public_not_allowed');

    const afterCoachCount = (await db().select({ id: posts.id }).from(posts)).length;
    expect(afterCoachCount).toBe(beforeCoachCount);
  });

  it('enforces coach scope on create and GET /posts/targets, and blocks athletes/guardians', async () => {
    const staff = await caller(['management']);
    const coach = await caller(['coach']);
    const otherCoach = await caller(['coach']);
    const ownGroup = await createGroup(coach);
    const foreignGroup = await createGroup(otherCoach);
    const inactiveGroup = await createGroup(coach);
    await db().update(groups).set({ active: false }).where(eq(groups.id, inactiveGroup));

    const ownAthlete = await athleteCaller();
    const foreignAthlete = await athleteCaller();
    const inactiveAthlete = await athleteCaller();
    await addMember(ownGroup, ownAthlete.athleteId);
    await addMember(foreignGroup, foreignAthlete.athleteId);
    await addMember(ownGroup, inactiveAthlete.athleteId);
    await db()
      .update(athletes)
      .set({ status: 'inactive' })
      .where(eq(athletes.id, inactiveAthlete.athleteId));

    // Coach can publish to own group + own athlete.
    const ok = await call('POST', '/api/posts', coach, {
      type: 'notice',
      title: 'Aviso da turma',
      body: 'Tragam tênis.',
      targets: [
        { kind: 'group', groupId: ownGroup },
        { kind: 'athlete', athleteId: ownAthlete.athleteId },
      ],
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json<{ targets: unknown[] }>().targets).toHaveLength(2);

    const countBefore = (await db().select({ id: posts.id }).from(posts)).length;

    // Coach refused: everyone, role, foreign group, foreign athlete, pin.
    const forbiddenTargets: PostTarget[][] = [
      [{ kind: 'everyone' }],
      [{ kind: 'role', role: 'athlete' }],
      [{ kind: 'group', groupId: foreignGroup }],
      [{ kind: 'athlete', athleteId: foreignAthlete.athleteId }],
    ];
    for (const targets of forbiddenTargets) {
      const res = await call('POST', '/api/posts', coach, {
        type: 'notice',
        title: 'Fora do escopo',
        body: 'Corpo',
        targets,
      });
      expect(res.statusCode).toBe(403);
      expect(errorOf(res).code).toBe('target_not_allowed');
    }

    const pinRes = await call('POST', '/api/posts', coach, {
      type: 'notice',
      title: 'Tentativa pin',
      body: 'Corpo',
      pinned: true,
      targets: [{ kind: 'group', groupId: ownGroup }],
    });
    expect(pinRes.statusCode).toBe(403);
    expect(errorOf(pinRes).code).toBe('pin_not_allowed');

    // Athlete cannot create posts.
    const athleteRes = await call('POST', '/api/posts', ownAthlete, {
      type: 'notice',
      title: 'Atleta',
      body: 'Corpo',
      targets: [{ kind: 'everyone' }],
    });
    expect(athleteRes.statusCode).toBe(403);

    expect((await db().select({ id: posts.id }).from(posts)).length).toBe(countBefore);

    // GET /posts/targets: coach sees only own active groups and own coached athletes.
    const coachTargets = await call('GET', '/api/posts/targets', coach);
    expect(coachTargets.statusCode).toBe(200);
    const ctBody = coachTargets.json<{
      groups: { id: string; name: string }[];
      athletes: { id: string; name: string }[];
    }>();
    expect(ctBody.groups.map((g) => g.id)).toEqual([ownGroup]);
    expect(ctBody.athletes.map((a) => a.id)).toEqual([ownAthlete.athleteId]);

    // Staff sees active groups (excluding inactiveGroup) and active athletes (excluding inactiveAthlete).
    const staffTargets = await call('GET', '/api/posts/targets', staff);
    expect(staffTargets.statusCode).toBe(200);
    const stBody = staffTargets.json<{
      groups: { id: string }[];
      athletes: { id: string }[];
    }>();
    const staffGroupIds = stBody.groups.map((g) => g.id);
    const staffAthleteIds = stBody.athletes.map((a) => a.id);
    expect(staffGroupIds).toContain(ownGroup);
    expect(staffGroupIds).toContain(foreignGroup);
    expect(staffGroupIds).not.toContain(inactiveGroup);
    expect(staffAthleteIds).toContain(ownAthlete.athleteId);
    expect(staffAthleteIds).toContain(foreignAthlete.athleteId);
    expect(staffAthleteIds).not.toContain(inactiveAthlete.athleteId);

    // Athlete gets 403 on GET /posts/targets.
    expect((await call('GET', '/api/posts/targets', ownAthlete)).statusCode).toBe(403);
  });

  it('returns 400 with coded rules on invalid create input', async () => {
    const staff = await caller(['management']);

    const noBody = await call('POST', '/api/posts', staff, {
      type: 'notice',
      title: 'Sem corpo',
      targets: [{ kind: 'everyone' }],
    });
    expect(noBody.statusCode).toBe(400);
    expect(errorOf(noBody).code).toBe('validation_failed');

    const oneOption = await call('POST', '/api/posts', staff, {
      type: 'poll',
      title: 'Uma opção',
      targets: [{ kind: 'everyone' }],
      pollOptions: ['Única'],
    });
    expect(oneOption.statusCode).toBe(400);
    expect(errorOf(oneOption).code).toBe('invalid_poll_options');

    const pastClose = await call('POST', '/api/posts', staff, {
      type: 'poll',
      title: 'No passado',
      targets: [{ kind: 'everyone' }],
      pollOptions: ['A', 'B'],
      pollClosesAt: PAST,
    });
    expect(pastClose.statusCode).toBe(400);
    expect(errorOf(pastClose).code).toBe('poll_closes_in_past');
  });
});

describe('Posts API — edit, poll edge cases, delete, pin cap and comments-open', () => {
  it('sets editedAt on PATCH, audits without body, refuses poll fields on non-poll and emptying body', async () => {
    const staff = await caller(['management']);
    const coach = await caller(['coach']);
    const ownGroup = await createGroup(coach);

    const createRes = await call('POST', '/api/posts', coach, {
      type: 'notice',
      title: 'Original',
      body: 'Corpo original secreto',
      targets: [{ kind: 'group', groupId: ownGroup }],
    });
    expect(createRes.statusCode).toBe(201);
    const postId = createRes.json<{ id: string }>().id;

    // Non-poll PATCH with poll fields must be refused cleanly with 400 (NOT 500).
    for (const badPatch of [
      { pollOptions: ['A', 'B'] },
      { pollMultiple: true },
      { pollClosesAt: FUTURE },
    ]) {
      const res = await call('PATCH', `/api/posts/${postId}`, coach, badPatch);
      expect(res.statusCode).toBe(400);
    }

    // Emptying body on a non-poll post returns 400 body_required.
    const emptyBodyRes = await call('PATCH', `/api/posts/${postId}`, coach, { body: '' });
    expect(emptyBodyRes.statusCode).toBe(400);
    expect(errorOf(emptyBodyRes).code).toBe('body_required');

    // Valid edit sets editedAt and audits without body text.
    const editRes = await call('PATCH', `/api/posts/${postId}`, coach, {
      title: 'Atualizado',
      body: 'Novo corpo sigiloso',
    });
    expect(editRes.statusCode).toBe(200);
    const edited = editRes.json<{ title: string; body: string; editedAt: string | null }>();
    expect(edited.title).toBe('Atualizado');
    expect(edited.body).toBe('Novo corpo sigiloso');
    expect(edited.editedAt).not.toBeNull();

    const audit = await latestAuditFor(postId);
    expect(audit?.action).toBe('post.update');
    expect(JSON.stringify(audit?.changes)).not.toContain('sigiloso');
    expect(JSON.stringify(audit?.changes)).not.toContain('secreto');

    // Coach outside audience gets 404 and DB unchanged.
    const otherCoach = await caller(['coach']);
    const outsideRes = await call('PATCH', `/api/posts/${postId}`, otherCoach, {
      title: 'Hack',
    });
    expect(outsideRes.statusCode).toBe(404);

    // Coach cannot set isPublic: true on PATCH; staff can when switching target to everyone.
    const coachPubRes = await call('PATCH', `/api/posts/${postId}`, coach, {
      isPublic: true,
    });
    expect(coachPubRes.statusCode).toBe(403);
    expect(errorOf(coachPubRes).code).toBe('public_not_allowed');

    const pubRes = await call('PATCH', `/api/posts/${postId}`, staff, {
      isPublic: true,
      targets: [{ kind: 'everyone' }],
    });
    expect(pubRes.statusCode).toBe(200);
    expect(pubRes.json<{ isPublic: boolean }>().isPublic).toBe(true);

    const [rowAfter] = await db().select().from(posts).where(eq(posts.id, postId));
    expect(rowAfter?.title).toBe('Atualizado');
    expect(rowAfter?.isPublic).toBe(true);
  });

  it('allows editing a closed poll without changing pollClosesAt and locks options after first vote', async () => {
    const staff = await caller(['management']);
    const voter = await athleteCaller();

    // Insert an already-closed poll directly.
    const pollId = await createPostRow(staff.userId, [{ kind: 'everyone' }], {
      type: 'poll',
      title: 'Enquete antiga',
      body: null,
      pollMultiple: false,
      pollClosesAt: new Date(PAST),
    });
    const insertedOpts = await db()
      .insert(pollOptions)
      .values([
        { postId: pollId, position: 0, label: 'Sim' },
        { postId: pollId, position: 1, label: 'Não' },
      ])
      .returning({ id: pollOptions.id });

    // Editing title without touching pollClosesAt succeeds even though pollClosesAt is in the past.
    const editTitle = await call('PATCH', `/api/posts/${pollId}`, staff, {
      title: 'Enquete antiga (corrigida)',
    });
    expect(editTitle.statusCode).toBe(200);
    expect(editTitle.json<{ title: string }>().title).toBe('Enquete antiga (corrigida)');

    // Record a vote, then try changing pollOptions / pollMultiple -> 409 poll_options_locked.
    await db().insert(pollVotes).values({
      optionId: insertedOpts[0]!.id,
      userId: voter.userId,
      postId: pollId,
    });

    const lockOpts = await call('PATCH', `/api/posts/${pollId}`, staff, {
      pollOptions: ['Sim', 'Não', 'Talvez'],
    });
    expect(lockOpts.statusCode).toBe(409);
    expect(errorOf(lockOpts).code).toBe('poll_options_locked');

    const lockMulti = await call('PATCH', `/api/posts/${pollId}`, staff, {
      pollMultiple: true,
    });
    expect(lockMulti.statusCode).toBe(409);
    expect(errorOf(lockMulti).code).toBe('poll_options_locked');

    // Extending pollClosesAt to the future still works after votes exist.
    const extendRes = await call('PATCH', `/api/posts/${pollId}`, staff, {
      pollClosesAt: FUTURE,
    });
    expect(extendRes.statusCode).toBe(200);
  });

  it('enforces the 3-pin cap (409 too_many_pinned), unpin, comments-open toggle, and soft delete', async () => {
    const staff = await caller(['management']);
    const coach = await caller(['coach']);
    const ownGroup = await createGroup(coach);

    // Clean any previously pinned posts so this test controls the exact 3-pin cap.
    await db().update(posts).set({ pinnedAt: null, pinnedBy: null });

    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      ids.push(
        await createPostRow(coach.userId, [{ kind: 'group', groupId: ownGroup }], {
          title: `Post ${i + 1}`,
        }),
      );
    }

    // Coach cannot pin even their own post.
    const coachPin = await call('POST', `/api/posts/${ids[0]}/pin`, coach);
    expect(coachPin.statusCode).toBe(403);
    expect(errorOf(coachPin).code).toBe('pin_not_allowed');

    // Staff pins 3 posts.
    for (let i = 0; i < 3; i++) {
      const res = await call('POST', `/api/posts/${ids[i]}/pin`, staff);
      expect(res.statusCode).toBe(200);
      expect(res.json<{ pinnedAt: string | null }>().pinnedAt).not.toBeNull();
    }
    expect((await latestAuditFor(ids[0]!))?.action).toBe('post.pin');

    // 4th pin returns 409 too_many_pinned and leaves DB unchanged.
    const fourthPin = await call('POST', `/api/posts/${ids[3]}/pin`, staff);
    expect(fourthPin.statusCode).toBe(409);
    expect(errorOf(fourthPin).code).toBe('too_many_pinned');
    const [fourthRow] = await db().select().from(posts).where(eq(posts.id, ids[3]!));
    expect(fourthRow?.pinnedAt).toBeNull();

    // Unpin one, then pin the 4th succeeds.
    const unpin = await call('DELETE', `/api/posts/${ids[0]}/pin`, staff);
    expect(unpin.statusCode).toBe(200);
    expect(unpin.json<{ pinnedAt: string | null }>().pinnedAt).toBeNull();
    expect((await latestAuditFor(ids[0]!))?.action).toBe('post.unpin');

    const fourthPinOk = await call('POST', `/api/posts/${ids[3]}/pin`, staff);
    expect(fourthPinOk.statusCode).toBe(200);

    // Comments open / close by coach author + audit.
    const closeComments = await call('DELETE', `/api/posts/${ids[0]}/comments-open`, coach);
    expect(closeComments.statusCode).toBe(200);
    expect(closeComments.json<{ commentsOpen: boolean }>().commentsOpen).toBe(false);
    expect((await latestAuditFor(ids[0]!))?.action).toBe('post.close_comments');

    const openComments = await call('POST', `/api/posts/${ids[0]}/comments-open`, coach);
    expect(openComments.statusCode).toBe(200);
    expect(openComments.json<{ commentsOpen: boolean }>().commentsOpen).toBe(true);
    expect((await latestAuditFor(ids[0]!))?.action).toBe('post.open_comments');

    // Soft delete vanishes from list and detail, audited without body.
    const delRes = await call('DELETE', `/api/posts/${ids[0]}`, coach);
    expect(delRes.statusCode).toBe(204);
    expect((await latestAuditFor(ids[0]!))?.action).toBe('post.delete');
    expect((await call('GET', `/api/posts/${ids[0]}`, staff)).statusCode).toBe(404);
  });

  it('records post.pin, post.unpin, post.close_comments and post.open_comments on POST and PATCH (M8-D15)', async () => {
    const staff = await caller(['management']);
    await db().update(posts).set({ pinnedAt: null, pinnedBy: null });

    const createRes = await call('POST', '/api/posts', staff, {
      type: 'notice',
      title: 'Fixado na criação',
      body: 'Corpo secreto criação',
      pinned: true,
      targets: [{ kind: 'everyone' }],
    });
    expect(createRes.statusCode).toBe(201);
    const postId = createRes.json<{ id: string }>().id;
    expect(await allAuditActionsFor(postId)).toEqual(['post.create', 'post.pin']);

    const unpinPatch = await call('PATCH', `/api/posts/${postId}`, staff, { pinned: false });
    expect(unpinPatch.statusCode).toBe(200);
    expect(await allAuditActionsFor(postId)).toEqual([
      'post.create',
      'post.pin',
      'post.update',
      'post.unpin',
    ]);

    const repinAndClosePatch = await call('PATCH', `/api/posts/${postId}`, staff, {
      pinned: true,
      commentsOpen: false,
    });
    expect(repinAndClosePatch.statusCode).toBe(200);
    expect(await allAuditActionsFor(postId)).toEqual([
      'post.create',
      'post.pin',
      'post.update',
      'post.unpin',
      'post.update',
      'post.pin',
      'post.close_comments',
    ]);

    const reopenPatch = await call('PATCH', `/api/posts/${postId}`, staff, { commentsOpen: true });
    expect(reopenPatch.statusCode).toBe(200);
    expect(await allAuditActionsFor(postId)).toEqual([
      'post.create',
      'post.pin',
      'post.update',
      'post.unpin',
      'post.update',
      'post.pin',
      'post.close_comments',
      'post.update',
      'post.open_comments',
    ]);
  });

  it('returns 403 and leaves DB unchanged when a reachable athlete or non-author coach calls delete, comments-open, or pin', async () => {
    const staff = await caller(['management']);
    const authorCoach = await caller(['coach']);
    const otherCoach = await caller(['coach']);
    const athlete = await athleteCaller();

    await db().update(posts).set({ pinnedAt: null, pinnedBy: null });

    const postId = await createPostRow(authorCoach.userId, [{ kind: 'everyone' }], {
      title: 'Post alcançável',
    });

    for (const unauthorized of [athlete, otherCoach]) {
      // DELETE /posts/:id -> 403, deletedAt stays null.
      const delRes = await call('DELETE', `/api/posts/${postId}`, unauthorized);
      expect(delRes.statusCode).toBe(403);
      const [afterDel] = await db().select().from(posts).where(eq(posts.id, postId));
      expect(afterDel?.deletedAt).toBeNull();

      // DELETE /posts/:id/comments-open -> 403, commentsOpen stays true.
      const closeRes = await call('DELETE', `/api/posts/${postId}/comments-open`, unauthorized);
      expect(closeRes.statusCode).toBe(403);
      const [afterClose] = await db().select().from(posts).where(eq(posts.id, postId));
      expect(afterClose?.commentsOpen).toBe(true);

      // POST /posts/:id/pin -> 403 pin_not_allowed, pinnedAt stays null.
      const pinRes = await call('POST', `/api/posts/${postId}/pin`, unauthorized);
      expect(pinRes.statusCode).toBe(403);
      expect(errorOf(pinRes).code).toBe('pin_not_allowed');
      const [afterPin] = await db().select().from(posts).where(eq(posts.id, postId));
      expect(afterPin?.pinnedAt).toBeNull();
    }

    // Close comments as author, pin as staff, then verify athlete and otherCoach get 403 on reopen and unpin.
    expect(
      (await call('DELETE', `/api/posts/${postId}/comments-open`, authorCoach)).statusCode,
    ).toBe(200);
    expect((await call('POST', `/api/posts/${postId}/pin`, staff)).statusCode).toBe(200);

    for (const unauthorized of [athlete, otherCoach]) {
      const openRes = await call('POST', `/api/posts/${postId}/comments-open`, unauthorized);
      expect(openRes.statusCode).toBe(403);
      const [afterOpen] = await db().select().from(posts).where(eq(posts.id, postId));
      expect(afterOpen?.commentsOpen).toBe(false);

      const unpinRes = await call('DELETE', `/api/posts/${postId}/pin`, unauthorized);
      expect(unpinRes.statusCode).toBe(403);
      expect(errorOf(unpinRes).code).toBe('pin_not_allowed');
      const [afterUnpin] = await db().select().from(posts).where(eq(posts.id, postId));
      expect(afterUnpin?.pinnedAt).not.toBeNull();
    }
  });

  it('prevents >3 pinned posts under concurrent pin requests and frees a slot when a pinned post is soft-deleted', async () => {
    const staff = await caller(['management']);
    await db().update(posts).set({ pinnedAt: null, pinnedBy: null });

    const postIds: string[] = [];
    for (let i = 0; i < 5; i++) {
      postIds.push(
        await createPostRow(staff.userId, [{ kind: 'everyone' }], { title: `Concorrente ${i}` }),
      );
    }

    // Pin 2 posts sequentially so exactly 1 slot remains.
    expect((await call('POST', `/api/posts/${postIds[0]}/pin`, staff)).statusCode).toBe(200);
    expect((await call('POST', `/api/posts/${postIds[1]}/pin`, staff)).statusCode).toBe(200);

    // Race 3 concurrent pin requests for the last remaining slot.
    const responses = await Promise.all([
      call('POST', `/api/posts/${postIds[2]}/pin`, staff),
      call('POST', `/api/posts/${postIds[3]}/pin`, staff),
      call('POST', `/api/posts/${postIds[4]}/pin`, staff),
    ]);
    const statuses = responses.map((r) => r.statusCode).sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409, 409]);
    for (const r of responses.filter((res) => res.statusCode === 409)) {
      expect(errorOf(r).code).toBe('too_many_pinned');
    }

    const pinnedNow = await db()
      .select({ id: posts.id })
      .from(posts)
      .where(and(eq(posts.authorUserId, staff.userId)));
    const activePinnedIds = (
      await db()
        .select({ id: posts.id, pinnedAt: posts.pinnedAt, deletedAt: posts.deletedAt })
        .from(posts)
    ).filter((r) => r.pinnedAt !== null && r.deletedAt === null);
    expect(pinnedNow.length).toBeGreaterThanOrEqual(5);
    expect(activePinnedIds).toHaveLength(3);

    // Soft-deleting one of the pinned posts frees a slot.
    expect((await call('DELETE', `/api/posts/${postIds[0]}`, staff)).statusCode).toBe(204);
    const rejectedIndex = responses.findIndex((r) => r.statusCode === 409);
    const retryId = postIds[2 + rejectedIndex]!;
    const retryRes = await call('POST', `/api/posts/${retryId}/pin`, staff);
    expect(retryRes.statusCode).toBe(200);
  });
});

describe('Posts API — list order, cursor pagination of 20, type filter and seenAt', () => {
  it('orders pinned newest-first then unpinned newest-first, paginates 20 per page, and returns seenAt', async () => {
    const staff = await caller(['management']);
    const reader = await athleteCaller();
    const isolatedGroup = await createGroup(await caller(['coach']));
    await addMember(isolatedGroup, reader.athleteId);

    // Clear all pins before creating our controlled set.
    await db().update(posts).set({ pinnedAt: null, pinnedBy: null });

    // Create 25 posts aimed only at isolatedGroup: 2 pinned + 23 unpinned.
    // Timestamps are derived from the real clock plus a margin, so they always sort ahead of
    // the posts earlier tests created with the database default (the real current time).
    const base = Date.now() + 24 * 60 * 60 * 1000;
    const createdIds: string[] = [];
    for (let i = 0; i < 25; i++) {
      const createdAt = new Date(base + i * 60 * 1000);
      const pinnedAt =
        i === 2
          ? new Date(base + 25 * 60 * 60 * 1000)
          : i === 5
            ? new Date(base + 27 * 60 * 60 * 1000)
            : null;
      const id = await createPostRow(staff.userId, [{ kind: 'group', groupId: isolatedGroup }], {
        type: i === 0 ? 'achievement' : 'notice',
        title: `Post ${i}`,
        createdAt,
        pinnedAt,
        pinnedBy: pinnedAt ? staff.userId : null,
      });
      createdIds.push(id);
    }

    // Initially seenAt is null.
    const page1Res = await call('GET', '/api/posts', reader);
    expect(page1Res.statusCode).toBe(200);
    const page1 = page1Res.json<{
      items: { id: string; pinnedAt: string | null }[];
      nextCursor: string | null;
      seenAt: string | null;
    }>();
    expect(page1.seenAt).toBeNull();
    expect(page1.items).toHaveLength(20);
    expect(page1.nextCursor).not.toBeNull();

    // Pinned newest first: index 5 (12:00), then index 2 (10:00), then unpinned newest (index 24).
    expect(page1.items[0]?.id).toBe(createdIds[5]);
    expect(page1.items[1]?.id).toBe(createdIds[2]);
    expect(page1.items[2]?.id).toBe(createdIds[24]);

    // Second page via cursor.
    const page2Res = await call(
      'GET',
      `/api/posts?cursor=${encodeURIComponent(page1.nextCursor!)}`,
      reader,
    );
    expect(page2Res.statusCode).toBe(200);
    const page2 = page2Res.json<{
      items: { id: string }[];
      nextCursor: string | null;
    }>();
    expect(page2.items.length).toBeGreaterThanOrEqual(5);

    const allIds = [...page1.items, ...page2.items].map((item) => item.id);
    for (const id of createdIds) {
      expect(allIds).toContain(id);
    }
    expect(new Set(allIds).size).toBe(allIds.length);

    // Type filter.
    const typeRes = await call('GET', '/api/posts?type=achievement', reader);
    expect(typeRes.statusCode).toBe(200);
    const typeItems = typeRes.json<{ items: { id: string }[] }>().items;
    expect(typeItems.map((i) => i.id)).toContain(createdIds[0]);
    expect(typeItems.map((i) => i.id)).not.toContain(createdIds[1]);

    // seenAt reflects feed_reads.seen_at before this call.
    const seen = new Date('2026-12-09T18:00:00.000Z');
    await db().insert(feedReads).values({ userId: reader.userId, seenAt: seen });
    const withSeenRes = await call('GET', '/api/posts', reader);
    expect(withSeenRes.statusCode).toBe(200);
    expect(withSeenRes.json<{ seenAt: string | null }>().seenAt).toBe(seen.toISOString());

    // Malformed cursor -> 400.
    const badCursor = await call('GET', '/api/posts?cursor=not-a-valid-cursor', reader);
    expect(badCursor.statusCode).toBe(400);
    expect(errorOf(badCursor).code).toBe('validation_failed');
  });
});
