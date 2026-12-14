import { type PostTarget } from '@escolinha/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorOf, feedbackFixtures } from '../../../test/helpers/feedback-fixtures.js';
import { fixtures, multipartForm } from '../../../test/helpers/files.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { auditLogs, postImages, posts, postTargets } from '../../db/schema/index.js';

// Public flag for posts (M8 spec M8-D7, M8-D15, §4.1, §5, §8 task M8-9):
// management/admin only, notice/news/achievement aimed solely at everyone,
// audited as post.publish_public / post.unpublish_public; the public read is M9-D11.

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

const NOW = new Date('2026-12-10T15:00:00.000Z');
const f = feedbackFixtures(db, () => app, 'post-public');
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

async function postAuditsFor(postId: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'post'), eq(auditLogs.entityId, postId)))
    .orderBy(auditLogs.id);
}

async function latestAuditFor(postId: string) {
  const [row] = await db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'post'), eq(auditLogs.entityId, postId)))
    .orderBy(desc(auditLogs.id))
    .limit(1);
  return row;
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
      title: 'Aviso direto',
      body: 'Corpo direto',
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

describe('Public flag for posts — creation (M8-D7, M8-D15)', () => {
  it('allows management and admin to create public notice, news and achievement aimed at everyone and audits post.publish_public without body', async () => {
    const management = await caller(['management']);
    const admin = await caller(['admin']);

    const cases: Array<{ who: typeof management; type: 'notice' | 'news' | 'achievement' }> = [
      { who: management, type: 'notice' },
      { who: management, type: 'news' },
      { who: admin, type: 'achievement' },
    ];

    for (const { who, type } of cases) {
      const secretBody = `Corpo confidencial ${type} 12345`;
      const res = await call('POST', '/api/posts', who, {
        type,
        title: `Publicação pública ${type}`,
        body: secretBody,
        isPublic: true,
        targets: [{ kind: 'everyone' }],
      });
      expect(res.statusCode, `create public ${type}`).toBe(201);
      const created = res.json<{ id: string; isPublic: boolean; type: string }>();
      expect(created.isPublic).toBe(true);
      expect(created.type).toBe(type);

      const [dbRow] = await db().select().from(posts).where(eq(posts.id, created.id));
      expect(dbRow?.isPublic).toBe(true);

      const audits = await postAuditsFor(created.id);
      expect(audits.map((a) => a.action)).toEqual(['post.create', 'post.publish_public']);
      for (const audit of audits) {
        expect(JSON.stringify(audit.changes)).not.toContain(secretBody);
      }
    }
  });

  it('refuses coach creating a public post with 403 public_not_allowed and leaves DB unchanged', async () => {
    const coach = await caller(['coach']);
    const ownGroup = await createGroup(coach);
    const beforeCount = (await db().select({ id: posts.id }).from(posts)).length;

    const withOwnGroup = await call('POST', '/api/posts', coach, {
      type: 'news',
      title: 'Tentativa coach turma',
      body: 'Corpo',
      isPublic: true,
      targets: [{ kind: 'group', groupId: ownGroup }],
    });
    expect(withOwnGroup.statusCode).toBe(403);
    expect(errorOf(withOwnGroup).code).toBe('public_not_allowed');

    const withEveryone = await call('POST', '/api/posts', coach, {
      type: 'news',
      title: 'Tentativa coach todos',
      body: 'Corpo',
      isPublic: true,
      targets: [{ kind: 'everyone' }],
    });
    expect(withEveryone.statusCode).toBe(403);
    expect(errorOf(withEveryone).code).toBe('public_not_allowed');

    const athlete = await athleteCaller();
    const athleteRes = await call('POST', '/api/posts', athlete, {
      type: 'notice',
      title: 'Tentativa atleta',
      body: 'Corpo',
      isPublic: true,
      targets: [{ kind: 'everyone' }],
    });
    expect(athleteRes.statusCode).toBe(403);

    expect((await db().select({ id: posts.id }).from(posts)).length).toBe(beforeCount);
  });

  it('returns 400 public_requires_everyone when staff creates a public post aimed at a group, role or athlete', async () => {
    const staff = await caller(['management']);
    const coach = await caller(['coach']);
    const groupId = await createGroup(coach);
    const athlete = await athleteCaller();
    const beforeCount = (await db().select({ id: posts.id }).from(posts)).length;

    const nonEveryoneTargets: PostTarget[][] = [
      [{ kind: 'group', groupId }],
      [{ kind: 'role', role: 'athlete' }],
      [{ kind: 'role', role: 'guardian' }],
      [{ kind: 'role', role: 'coach' }],
      [{ kind: 'athlete', athleteId: athlete.athleteId }],
    ];

    for (const targets of nonEveryoneTargets) {
      const res = await call('POST', '/api/posts', staff, {
        type: 'notice',
        title: 'Público restrito',
        body: 'Corpo',
        isPublic: true,
        targets,
      });
      expect(res.statusCode).toBe(400);
      expect(errorOf(res).code).toBe('public_requires_everyone');
    }

    expect((await db().select({ id: posts.id }).from(posts)).length).toBe(beforeCount);
  });

  it('returns 400 public_poll_not_allowed when staff creates a public poll', async () => {
    const staff = await caller(['management']);
    const beforeCount = (await db().select({ id: posts.id }).from(posts)).length;

    const res = await call('POST', '/api/posts', staff, {
      type: 'poll',
      title: 'Enquete pública?',
      isPublic: true,
      targets: [{ kind: 'everyone' }],
      pollOptions: ['Sim', 'Não'],
    });
    expect(res.statusCode).toBe(400);
    expect(errorOf(res).code).toBe('public_poll_not_allowed');

    expect((await db().select({ id: posts.id }).from(posts)).length).toBe(beforeCount);
  });
});

describe('Public flag for posts — edits, unpublish and delete (M8-D7, M8-D15)', () => {
  it('re-runs M8-D7 rules on edit: blocks changing target away from everyone, adding a second target, or making a poll public', async () => {
    const staff = await caller(['management']);
    const coach = await caller(['coach']);
    const groupId = await createGroup(coach);
    const athlete = await athleteCaller();

    const createRes = await call('POST', '/api/posts', staff, {
      type: 'news',
      title: 'Notícia do site',
      body: 'Texto público inicial',
      isPublic: true,
      targets: [{ kind: 'everyone' }],
    });
    expect(createRes.statusCode).toBe(201);
    const postId = createRes.json<{ id: string }>().id;

    // Changing target away from everyone on a public post -> 400 public_requires_everyone.
    for (const targets of [
      [{ kind: 'group', groupId }],
      [{ kind: 'role', role: 'guardian' }],
      [{ kind: 'athlete', athleteId: athlete.athleteId }],
    ]) {
      const res = await call('PATCH', `/api/posts/${postId}`, staff, { targets });
      expect(res.statusCode).toBe(400);
      expect(errorOf(res).code).toBe('public_requires_everyone');
    }

    // Adding a second target alongside everyone -> 400 (DB unchanged).
    const secondTargetRes = await call('PATCH', `/api/posts/${postId}`, staff, {
      targets: [{ kind: 'everyone' }, { kind: 'group', groupId }],
    });
    expect(secondTargetRes.statusCode).toBe(400);

    // DB targets remain solely everyone.
    const storedTargets = await db()
      .select()
      .from(postTargets)
      .where(eq(postTargets.postId, postId));
    expect(storedTargets).toHaveLength(1);
    expect(storedTargets[0]?.kind).toBe('everyone');

    // Promoting an existing private poll to public -> 400 public_poll_not_allowed.
    const pollRes = await call('POST', '/api/posts', staff, {
      type: 'poll',
      title: 'Enquete privada',
      targets: [{ kind: 'everyone' }],
      pollOptions: ['A', 'B'],
    });
    expect(pollRes.statusCode).toBe(201);
    const pollId = pollRes.json<{ id: string }>().id;

    const makePollPublic = await call('PATCH', `/api/posts/${pollId}`, staff, { isPublic: true });
    expect(makePollPublic.statusCode).toBe(400);
    expect(errorOf(makePollPublic).code).toBe('public_poll_not_allowed');

    const [pollRow] = await db().select().from(posts).where(eq(posts.id, pollId));
    expect(pollRow?.isPublic).toBe(false);
  });

  it('allows staff to edit a public post without duplicate publish audit, turn it private (auditing unpublish), promote again, and delete it', async () => {
    const staff = await caller(['management']);

    const createRes = await call('POST', '/api/posts', staff, {
      type: 'achievement',
      title: 'Medalha estadual',
      body: 'Primeiro texto sigiloso',
      isPublic: true,
      targets: [{ kind: 'everyone' }],
    });
    expect(createRes.statusCode).toBe(201);
    const postId = createRes.json<{ id: string }>().id;

    // Editing title/body while staying public does NOT emit a duplicate post.publish_public.
    const editRes = await call('PATCH', `/api/posts/${postId}`, staff, {
      title: 'Medalha estadual (corrigido)',
      body: 'Segundo texto sigiloso',
      isPublic: true,
    });
    expect(editRes.statusCode).toBe(200);
    expect(editRes.json<{ isPublic: boolean }>().isPublic).toBe(true);
    expect((await postAuditsFor(postId)).map((a) => a.action)).toEqual([
      'post.create',
      'post.publish_public',
      'post.update',
    ]);

    // Turning a public post private succeeds and audits post.unpublish_public.
    const unpubRes = await call('PATCH', `/api/posts/${postId}`, staff, { isPublic: false });
    expect(unpubRes.statusCode).toBe(200);
    expect(unpubRes.json<{ isPublic: boolean }>().isPublic).toBe(false);
    expect((await postAuditsFor(postId)).map((a) => a.action)).toEqual([
      'post.create',
      'post.publish_public',
      'post.update',
      'post.update',
      'post.unpublish_public',
    ]);

    // Re-publishing a private post audits post.publish_public.
    const repubRes = await call('PATCH', `/api/posts/${postId}`, staff, { isPublic: true });
    expect(repubRes.statusCode).toBe(200);
    expect(repubRes.json<{ isPublic: boolean }>().isPublic).toBe(true);
    expect((await latestAuditFor(postId))?.action).toBe('post.publish_public');

    // Audit rows never contain the post body text.
    const allAudits = await postAuditsFor(postId);
    for (const audit of allAudits) {
      expect(JSON.stringify(audit.changes)).not.toContain('sigiloso');
    }

    // Soft-deleting a public post works cleanly.
    const delRes = await call('DELETE', `/api/posts/${postId}`, staff);
    expect(delRes.statusCode).toBe(204);
    expect((await call('GET', `/api/posts/${postId}`, staff)).statusCode).toBe(404);
    expect((await latestAuditFor(postId))?.action).toBe('post.delete');
  });

  it('refuses coach changing isPublic on edit (true or false) with 403 public_not_allowed and leaves DB unchanged', async () => {
    const coach = await caller(['coach']);
    const ownGroup = await createGroup(coach);

    const createRes = await call('POST', '/api/posts', coach, {
      type: 'notice',
      title: 'Aviso do treinador',
      body: 'Corpo do aviso',
      targets: [{ kind: 'group', groupId: ownGroup }],
    });
    expect(createRes.statusCode).toBe(201);
    const postId = createRes.json<{ id: string }>().id;

    const toPublic = await call('PATCH', `/api/posts/${postId}`, coach, { isPublic: true });
    expect(toPublic.statusCode).toBe(403);
    expect(errorOf(toPublic).code).toBe('public_not_allowed');

    const toPrivate = await call('PATCH', `/api/posts/${postId}`, coach, { isPublic: false });
    expect(toPrivate.statusCode).toBe(403);
    expect(errorOf(toPrivate).code).toBe('public_not_allowed');

    const [row] = await db().select().from(posts).where(eq(posts.id, postId));
    expect(row?.isPublic).toBe(false);
    expect(row?.editedAt).toBeNull();
  });

  it('preserves isPublic in the database when PATCH omits isPublic and emits no unpublish audit', async () => {
    const staff = await caller(['management']);

    const createRes = await call('POST', '/api/posts', staff, {
      type: 'notice',
      title: 'Aviso público original',
      body: 'Corpo do aviso público',
      isPublic: true,
      targets: [{ kind: 'everyone' }],
    });
    expect(createRes.statusCode).toBe(201);
    const postId = createRes.json<{ id: string }>().id;

    // Panel sends only changed fields (omitting isPublic).
    const editRes = await call('PATCH', `/api/posts/${postId}`, staff, {
      title: 'Aviso público atualizado',
    });
    expect(editRes.statusCode).toBe(200);
    expect(editRes.json<{ title: string; isPublic: boolean }>()).toMatchObject({
      title: 'Aviso público atualizado',
      isPublic: true,
    });

    const [row] = await db().select().from(posts).where(eq(posts.id, postId));
    expect(row?.title).toBe('Aviso público atualizado');
    expect(row?.isPublic).toBe(true);

    const actions = (await postAuditsFor(postId)).map((a) => a.action);
    expect(actions).toEqual(['post.create', 'post.publish_public', 'post.update']);
    expect(actions).not.toContain('post.unpublish_public');
  });

  it('blocks the coach author from editing or uploading images after management retargets their post to everyone and makes it public', async () => {
    const staff = await caller(['management']);
    const coach = await caller(['coach']);
    const ownGroup = await createGroup(coach);

    const createRes = await call('POST', '/api/posts', coach, {
      type: 'news',
      title: 'Notícia da turma',
      body: 'Corpo escrito pelo treinador',
      targets: [{ kind: 'group', groupId: ownGroup }],
    });
    expect(createRes.statusCode).toBe(201);
    const postId = createRes.json<{ id: string }>().id;

    const promoteRes = await call('PATCH', `/api/posts/${postId}`, staff, {
      targets: [{ kind: 'everyone' }],
      isPublic: true,
    });
    expect(promoteRes.statusCode).toBe(200);
    expect(promoteRes.json<{ isPublic: boolean }>().isPublic).toBe(true);

    // Coach author can no longer edit the post once its target is everyone.
    const coachEditRes = await call('PATCH', `/api/posts/${postId}`, coach, {
      title: 'Tentativa do treinador',
    });
    expect(coachEditRes.statusCode).toBe(403);
    expect(errorOf(coachEditRes).code).toBe('target_not_allowed');

    // Coach author can no longer upload images to the retargeted public post.
    const form = multipartForm([
      {
        name: 'file',
        filename: 'foto.png',
        contentType: 'image/png',
        content: fixtures.png(),
      },
    ]);
    const coachUploadRes = await app.inject({
      method: 'PUT',
      url: `/api/posts/${postId}/images`,
      headers: { ...form.headers, origin: TEST_APP_URL },
      cookies: { jp_session: coach.cookie },
      payload: form.payload,
    });
    expect(coachUploadRes.statusCode).toBe(403);

    const [rowAfter] = await db().select().from(posts).where(eq(posts.id, postId));
    expect(rowAfter?.title).toBe('Notícia da turma');
    expect(rowAfter?.isPublic).toBe(true);

    const imagesAfter = await db().select().from(postImages).where(eq(postImages.postId, postId));
    expect(imagesAfter).toHaveLength(0);
  });
});

describe('Public flag for posts — audience 404 outside the public read API', () => {
  it('still returns 404 outside the audience for a public row not aimed at everyone, and 401 without session', async () => {
    const staff = await caller(['management']);
    const coach = await caller(['coach']);
    const groupA = await createGroup(coach);

    const memberAthlete = await athleteCaller();
    await addMember(groupA, memberAthlete.athleteId);
    const outsiderAthlete = await athleteCaller();
    const outsiderGuardian = await guardianOf(outsiderAthlete.athleteId);

    // Simulate a DB row with is_public = true but restricted to groupA:
    // isPublic must never bypass the audience check.
    const restrictedPublicId = await createPostRow(
      staff.userId,
      [{ kind: 'group', groupId: groupA }],
      {
        title: 'Linha pública restrita',
        isPublic: true,
      },
    );

    expect((await call('GET', `/api/posts/${restrictedPublicId}`, memberAthlete)).statusCode).toBe(
      200,
    );
    expect(
      (await call('GET', `/api/posts/${restrictedPublicId}`, outsiderAthlete)).statusCode,
    ).toBe(404);
    expect(
      (await call('GET', `/api/posts/${restrictedPublicId}`, outsiderGuardian)).statusCode,
    ).toBe(404);

    // No unauthenticated access through the panel route. Since M9 (M9-D11) the public read API
    // serves the everyone-only post and still answers 404 for the row restricted to a group.
    const publicEveryoneRes = await call('POST', '/api/posts', staff, {
      type: 'notice',
      title: 'Público para todos',
      body: 'Visível no site na M9',
      isPublic: true,
      targets: [{ kind: 'everyone' }],
    });
    expect(publicEveryoneRes.statusCode).toBe(201);
    const publicId = publicEveryoneRes.json<{ id: string }>().id;

    expect((await call('GET', `/api/posts/${publicId}`, null)).statusCode).toBe(401);
    expect((await call('GET', `/api/public/posts/${publicId}`, null)).statusCode).toBe(200);
    expect((await call('GET', `/api/public/posts/${restrictedPublicId}`, null)).statusCode).toBe(
      404,
    );
  });
});
