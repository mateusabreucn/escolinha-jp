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
  auditLogs,
  people,
  postComments,
  postLikes,
  posts,
  postTargets,
} from '../../db/schema/index.js';

// Post likes and comments API with moderation (M8 spec §5, M8-D9, M8-D10, M8-D15, M8-D24, task M8-10).

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

/** 12:00 in Rio Verde on Thu 10 December 2026. */
const BASE_NOW = new Date('2026-12-10T15:00:00.000Z');
let currentNow = new Date(BASE_NOW);
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

const f = feedbackFixtures(db, () => app, 'post-comments');
const { call, caller, athleteCaller, guardianOf } = f;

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
  await db().delete(postComments);
  await db().delete(postLikes);
  await db().delete(postTargets);
  await db().delete(posts);
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

async function createPostRow(
  authorUserId: string,
  targets: readonly PostTarget[],
  overrides: Partial<typeof posts.$inferInsert> = {},
): Promise<string> {
  const [row] = await db()
    .insert(posts)
    .values({
      type: 'notice',
      title: 'Aviso da equipe',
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

async function commentAuditsFor(commentId: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'post_comment'), eq(auditLogs.entityId, commentId)))
    .orderBy(desc(auditLogs.id));
}

interface PostCommentResponse {
  id: string;
  author: { userId: string; name: string };
  body: string | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  canEdit: boolean;
  canDelete: boolean;
}

interface PostCommentsListResponse {
  items: PostCommentResponse[];
  nextCursor: string | null;
}

describe('Post likes and comments API — authentication (401)', () => {
  it('rejects all 6 routes without a session and leaves the database unchanged', async () => {
    const routes: Array<{ method: string; url: string; payload?: object }> = [
      { method: 'PUT', url: `/api/posts/${UNKNOWN}/like` },
      { method: 'DELETE', url: `/api/posts/${UNKNOWN}/like` },
      { method: 'GET', url: `/api/posts/${UNKNOWN}/comments` },
      { method: 'POST', url: `/api/posts/${UNKNOWN}/comments`, payload: { body: 'Olá' } },
      {
        method: 'PATCH',
        url: `/api/posts/${UNKNOWN}/comments/${UNKNOWN}`,
        payload: { body: 'Editado' },
      },
      { method: 'DELETE', url: `/api/posts/${UNKNOWN}/comments/${UNKNOWN}` },
    ];

    for (const route of routes) {
      const response = await call(route.method, route.url, null, route.payload);
      expect(response.statusCode, `${route.method} ${route.url}`).toBe(401);
    }

    expect(await db().select().from(postLikes)).toHaveLength(0);
    expect(await db().select().from(postComments)).toHaveLength(0);
  });
});

describe('Post likes API (M8-D9)', () => {
  it('likes and unlikes idempotently and reflects likeCount and liked in post list and detail', async () => {
    const staff = await caller(['management']);
    const athlete = await athleteCaller();
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    // Like twice = one like
    const like1 = await call('PUT', `/api/posts/${postId}/like`, athlete);
    expect(like1.statusCode).toBe(204);
    expect(like1.headers['cache-control']).toBe('no-store');

    const like2 = await call('PUT', `/api/posts/${postId}/like`, athlete);
    expect(like2.statusCode).toBe(204);

    const likesInDb = await db().select().from(postLikes).where(eq(postLikes.postId, postId));
    expect(likesInDb).toHaveLength(1);

    // Second user also likes
    const staffLike = await call('PUT', `/api/posts/${postId}/like`, staff);
    expect(staffLike.statusCode).toBe(204);

    // Detail reflects real likeCount and caller's liked state, without exposing likers
    const detailAsAthlete = await call('GET', `/api/posts/${postId}`, athlete);
    expect(detailAsAthlete.statusCode).toBe(200);
    const detailBody = detailAsAthlete.json<{ likeCount: number; liked: boolean }>();
    expect(detailBody.likeCount).toBe(2);
    expect(detailBody.liked).toBe(true);
    expect(detailBody).not.toHaveProperty('likers');

    // List reflects real likeCount and liked
    const listAsAthlete = await call('GET', '/api/posts', athlete);
    expect(listAsAthlete.statusCode).toBe(200);
    const listItem = listAsAthlete
      .json<{ items: Array<{ id: string; likeCount: number; liked: boolean }> }>()
      .items.find((item) => item.id === postId);
    expect(listItem?.likeCount).toBe(2);
    expect(listItem?.liked).toBe(true);

    // Unlike twice = idempotent 204
    const unlike1 = await call('DELETE', `/api/posts/${postId}/like`, athlete);
    expect(unlike1.statusCode).toBe(204);
    const unlike2 = await call('DELETE', `/api/posts/${postId}/like`, athlete);
    expect(unlike2.statusCode).toBe(204);

    const afterUnlike = await call('GET', `/api/posts/${postId}`, athlete);
    expect(afterUnlike.json<{ likeCount: number; liked: boolean }>()).toMatchObject({
      likeCount: 1,
      liked: false,
    });
  });

  it('rejects invalid post UUID on like routes with 400', async () => {
    const staff = await caller(['management']);
    const putBad = await call('PUT', '/api/posts/not-a-uuid/like', staff);
    expect(putBad.statusCode).toBe(400);
    const delBad = await call('DELETE', '/api/posts/not-a-uuid/like', staff);
    expect(delBad.statusCode).toBe(400);
  });
});

describe('Post comments API — create, list and cursor pagination (M8-D10, M8-D24)', () => {
  it('creates comments, lists them oldest first with author name, and updates post commentCount', async () => {
    const staff = await caller(['management']);
    const athlete = await athleteCaller();
    await db()
      .update(people)
      .set({ fullName: 'Maria Silva' })
      .where(eq(people.id, athlete.personId));
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    currentNow = new Date('2026-12-10T15:01:00.000Z');
    const c1 = await call('POST', `/api/posts/${postId}/comments`, athlete, {
      body: 'Primeiro comentário',
    });
    expect(c1.statusCode).toBe(201);
    expect(c1.headers['cache-control']).toBe('no-store');
    const comment1 = c1.json<PostCommentResponse>();
    expect(comment1).toMatchObject({
      author: { userId: athlete.userId, name: 'Maria Silva' },
      body: 'Primeiro comentário',
      editedAt: null,
      deletedAt: null,
      canEdit: true,
      canDelete: true,
    });

    currentNow = new Date('2026-12-10T15:02:00.000Z');
    const c2 = await call('POST', `/api/posts/${postId}/comments`, staff, {
      body: 'Segundo comentário',
    });
    expect(c2.statusCode).toBe(201);
    const comment2 = c2.json<PostCommentResponse>();

    const listRes = await call('GET', `/api/posts/${postId}/comments`, athlete);
    expect(listRes.statusCode).toBe(200);
    const list = listRes.json<PostCommentsListResponse>();
    expect(list.nextCursor).toBeNull();
    expect(list.items.map((item) => item.id)).toEqual([comment1.id, comment2.id]);
    expect(list.items[0]).toMatchObject({ canEdit: true, canDelete: true });
    expect(list.items[1]).toMatchObject({ canEdit: false, canDelete: false });

    // Post detail reflects commentCount = 2
    const detailRes = await call('GET', `/api/posts/${postId}`, athlete);
    expect(detailRes.json<{ commentCount: number }>().commentCount).toBe(2);
  });

  it('paginates comments oldest-first at 50 per page and rejects an invalid cursor', async () => {
    const staff = await caller(['management']);
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    const insertedIds: string[] = [];
    for (let i = 0; i < 55; i += 1) {
      const [row] = await db()
        .insert(postComments)
        .values({
          postId,
          authorUserId: staff.userId,
          body: `Comentário ${i + 1}`,
          createdAt: new Date(BASE_NOW.getTime() + i * 1000),
        })
        .returning({ id: postComments.id });
      insertedIds.push(row!.id);
    }

    const page1Res = await call('GET', `/api/posts/${postId}/comments`, staff);
    expect(page1Res.statusCode).toBe(200);
    const page1 = page1Res.json<PostCommentsListResponse>();
    expect(page1.items).toHaveLength(50);
    expect(page1.nextCursor).not.toBeNull();
    expect(page1.items.map((i) => i.id)).toEqual(insertedIds.slice(0, 50));

    const page2Res = await call(
      'GET',
      `/api/posts/${postId}/comments?cursor=${encodeURIComponent(page1.nextCursor!)}`,
      staff,
    );
    expect(page2Res.statusCode).toBe(200);
    const page2 = page2Res.json<PostCommentsListResponse>();
    expect(page2.items).toHaveLength(5);
    expect(page2.nextCursor).toBeNull();
    expect(page2.items.map((i) => i.id)).toEqual(insertedIds.slice(50));

    const badCursor = await call('GET', `/api/posts/${postId}/comments?cursor=not-valid`, staff);
    expect(badCursor.statusCode).toBe(400);
  });

  it('returns only comments belonging to the requested post, never leaking comments from another or private post', async () => {
    const staff = await caller(['management']);
    const athleteA = await athleteCaller();
    const athleteB = await athleteCaller();

    const reachablePostId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);
    const privatePostId = await createPostRow(staff.userId, [
      { kind: 'athlete', athleteId: athleteA.athleteId },
    ]);

    const reachableComment = (
      await call('POST', `/api/posts/${reachablePostId}/comments`, athleteB, {
        body: 'Comentário do post público',
      })
    ).json<PostCommentResponse>();
    await call('POST', `/api/posts/${privatePostId}/comments`, athleteA, {
      body: 'Comentário privado do atleta A',
    });

    const listRes = await call('GET', `/api/posts/${reachablePostId}/comments`, athleteB);
    expect(listRes.statusCode).toBe(200);
    const list = listRes.json<PostCommentsListResponse>();
    expect(list.items.map((item) => item.id)).toEqual([reachableComment.id]);
    expect(list.items.map((item) => item.body)).toEqual(['Comentário do post público']);
  });

  it('tie-breaks pagination by id when 51 comments share the exact same createdAt across the page boundary', async () => {
    const staff = await caller(['management']);
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    const insertedIds: string[] = [];
    for (let i = 0; i < 51; i += 1) {
      const [row] = await db()
        .insert(postComments)
        .values({
          postId,
          authorUserId: staff.userId,
          body: `Mesmo instante ${i + 1}`,
          createdAt: BASE_NOW,
        })
        .returning({ id: postComments.id });
      insertedIds.push(row!.id);
    }

    const page1Res = await call('GET', `/api/posts/${postId}/comments`, staff);
    expect(page1Res.statusCode).toBe(200);
    const page1 = page1Res.json<PostCommentsListResponse>();
    expect(page1.items).toHaveLength(50);
    expect(page1.nextCursor).not.toBeNull();

    const page2Res = await call(
      'GET',
      `/api/posts/${postId}/comments?cursor=${encodeURIComponent(page1.nextCursor!)}`,
      staff,
    );
    expect(page2Res.statusCode).toBe(200);
    const page2 = page2Res.json<PostCommentsListResponse>();
    expect(page2.items).toHaveLength(1);
    expect(page2.nextCursor).toBeNull();

    const combinedIds = [...page1.items, ...page2.items].map((item) => item.id);
    expect(combinedIds).toHaveLength(51);
    expect(new Set(combinedIds).size).toBe(51);
    expect(combinedIds).toEqual([...insertedIds].sort());
  });

  it('validates comment body length (1..2000) on POST and PATCH', async () => {
    const staff = await caller(['management']);
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    expect(
      (await call('POST', `/api/posts/${postId}/comments`, staff, { body: '   ' })).statusCode,
    ).toBe(400);
    expect(
      (await call('POST', `/api/posts/${postId}/comments`, staff, { body: 'a'.repeat(2001) }))
        .statusCode,
    ).toBe(400);

    const created = (
      await call('POST', `/api/posts/${postId}/comments`, staff, { body: 'Texto inicial' })
    ).json<PostCommentResponse>();

    expect(
      (
        await call('PATCH', `/api/posts/${postId}/comments/${created.id}`, staff, {
          body: '',
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await call('PATCH', `/api/posts/${postId}/comments/${created.id}`, staff, {
          body: 'a'.repeat(2001),
        })
      ).statusCode,
    ).toBe(400);
  });
});

describe('Post comments API — edit, delete, moderation and audit (M8-D10, M8-D15)', () => {
  it('lets the author edit their own comment, sets editedAt, and audits the previous text', async () => {
    const staff = await caller(['management']);
    const athlete = await athleteCaller();
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    const created = (
      await call('POST', `/api/posts/${postId}/comments`, athlete, { body: 'Texto original' })
    ).json<PostCommentResponse>();

    currentNow = new Date('2026-12-10T15:10:00.000Z');
    const editRes = await call('PATCH', `/api/posts/${postId}/comments/${created.id}`, athlete, {
      body: 'Texto corrigido',
    });
    expect(editRes.statusCode).toBe(200);
    const edited = editRes.json<PostCommentResponse>();
    expect(edited.body).toBe('Texto corrigido');
    expect(edited.editedAt).toBe(currentNow.toISOString());
    expect(edited.deletedAt).toBeNull();

    const audits = await commentAuditsFor(created.id);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      action: 'post_comment.update',
      entity: 'post_comment',
      entityId: created.id,
      actorUserId: athlete.userId,
      changes: { body: { before: 'Texto original', after: 'Texto corrigido' } },
    });
  });

  it('enforces edit and delete role rules across author, other family, coach post-author, management and admin', async () => {
    const coach = await caller(['coach']);
    const management = await caller(['management']);
    const admin = await caller(['admin']);
    const author = await athleteCaller();
    const otherFamily = await athleteCaller();
    const postId = await createPostRow(coach.userId, [{ kind: 'everyone' }]);

    const createOne = async (body: string) =>
      (
        await call('POST', `/api/posts/${postId}/comments`, author, { body })
      ).json<PostCommentResponse>();

    const c1 = await createOne('Comentário 1');

    // Other family member: 403 comment_not_author on both edit and delete
    const familyEdit = await call('PATCH', `/api/posts/${postId}/comments/${c1.id}`, otherFamily, {
      body: 'Invasão',
    });
    expect(familyEdit.statusCode).toBe(403);
    expect(errorOf(familyEdit).code).toBe('comment_not_author');

    const familyDelete = await call(
      'DELETE',
      `/api/posts/${postId}/comments/${c1.id}`,
      otherFamily,
    );
    expect(familyDelete.statusCode).toBe(403);
    expect(errorOf(familyDelete).code).toBe('comment_not_author');

    // Coach who authored the post (but not the comment): 403 comment_not_author on both edit and delete
    const coachEdit = await call('PATCH', `/api/posts/${postId}/comments/${c1.id}`, coach, {
      body: 'Edição do treinador',
    });
    expect(coachEdit.statusCode).toBe(403);
    expect(errorOf(coachEdit).code).toBe('comment_not_author');

    const coachDelete = await call('DELETE', `/api/posts/${postId}/comments/${c1.id}`, coach);
    expect(coachDelete.statusCode).toBe(403);
    expect(errorOf(coachDelete).code).toBe('comment_not_author');

    // Management and admin cannot edit another's comment (403 comment_not_author)
    const mgmtEdit = await call('PATCH', `/api/posts/${postId}/comments/${c1.id}`, management, {
      body: 'Edição gestão',
    });
    expect(mgmtEdit.statusCode).toBe(403);
    expect(errorOf(mgmtEdit).code).toBe('comment_not_author');

    const adminEdit = await call('PATCH', `/api/posts/${postId}/comments/${c1.id}`, admin, {
      body: 'Edição admin',
    });
    expect(adminEdit.statusCode).toBe(403);
    expect(errorOf(adminEdit).code).toBe('comment_not_author');

    // DB unchanged and no audit row written after all denied attempts
    const [unchanged] = await db().select().from(postComments).where(eq(postComments.id, c1.id));
    expect(unchanged?.body).toBe('Comentário 1');
    expect(unchanged?.deletedAt).toBeNull();
    expect(await commentAuditsFor(c1.id)).toHaveLength(0);

    // Management deletes another's comment -> 200, body blanked, audit holds previous text
    currentNow = new Date('2026-12-10T15:20:00.000Z');
    const mgmtDelete = await call('DELETE', `/api/posts/${postId}/comments/${c1.id}`, management);
    expect(mgmtDelete.statusCode).toBe(200);
    expect(mgmtDelete.json<PostCommentResponse>()).toMatchObject({
      id: c1.id,
      body: null,
      deletedAt: currentNow.toISOString(),
      canEdit: false,
      canDelete: false,
    });

    const [deletedByMgmt] = await db()
      .select()
      .from(postComments)
      .where(eq(postComments.id, c1.id));
    expect(deletedByMgmt?.body).toBe('');
    expect(deletedByMgmt?.deletedBy).toBe(management.userId);

    const mgmtAudits = await commentAuditsFor(c1.id);
    expect(mgmtAudits).toHaveLength(1);
    expect(mgmtAudits[0]).toMatchObject({
      action: 'post_comment.delete',
      entity: 'post_comment',
      entityId: c1.id,
      actorUserId: management.userId,
      changes: { body: { before: 'Comentário 1', after: null } },
    });

    // Admin deletes another's comment -> 200, body blanked, audit holds previous text
    const c2 = await createOne('Comentário 2');
    const adminDelete = await call('DELETE', `/api/posts/${postId}/comments/${c2.id}`, admin);
    expect(adminDelete.statusCode).toBe(200);
    expect(adminDelete.json<PostCommentResponse>().body).toBeNull();

    const [deletedByAdmin] = await db()
      .select()
      .from(postComments)
      .where(eq(postComments.id, c2.id));
    expect(deletedByAdmin?.body).toBe('');
    expect(deletedByAdmin?.deletedBy).toBe(admin.userId);
    expect((await commentAuditsFor(c2.id))[0]).toMatchObject({
      action: 'post_comment.delete',
      changes: { body: { before: 'Comentário 2', after: null } },
    });
  });

  it('blanks body on author soft delete, keeps tombstone in list, excludes from commentCount, and rejects re-edit/re-delete with 409', async () => {
    const staff = await caller(['management']);
    const author = await athleteCaller();
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);

    const created = (
      await call('POST', `/api/posts/${postId}/comments`, author, { body: 'Vou apagar isso' })
    ).json<PostCommentResponse>();

    currentNow = new Date('2026-12-10T15:30:00.000Z');
    const delRes = await call('DELETE', `/api/posts/${postId}/comments/${created.id}`, author);
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json<PostCommentResponse>()).toMatchObject({
      id: created.id,
      body: null,
      deletedAt: currentNow.toISOString(),
      canEdit: false,
      canDelete: false,
    });

    // Remains in GET /comments with body: null and deletedAt set
    const listRes = await call('GET', `/api/posts/${postId}/comments`, author);
    expect(listRes.json<PostCommentsListResponse>().items).toEqual([
      expect.objectContaining({
        id: created.id,
        body: null,
        deletedAt: currentNow.toISOString(),
        canEdit: false,
        canDelete: false,
      }),
    ]);

    // DB row has empty body
    const [row] = await db().select().from(postComments).where(eq(postComments.id, created.id));
    expect(row?.body).toBe('');
    expect(row?.deletedBy).toBe(author.userId);

    // Post commentCount excludes deleted comments
    const postDetail = await call('GET', `/api/posts/${postId}`, author);
    expect(postDetail.json<{ commentCount: number }>().commentCount).toBe(0);

    // Re-edit and re-delete answer 409 comment_deleted
    const reEdit = await call('PATCH', `/api/posts/${postId}/comments/${created.id}`, author, {
      body: 'Ressuscitando',
    });
    expect(reEdit.statusCode).toBe(409);
    expect(errorOf(reEdit).code).toBe('comment_deleted');

    const reDelete = await call('DELETE', `/api/posts/${postId}/comments/${created.id}`, staff);
    expect(reDelete.statusCode).toBe(409);
    expect(errorOf(reDelete).code).toBe('comment_deleted');

    // Only the original delete audit row exists
    expect(await commentAuditsFor(created.id)).toHaveLength(1);
  });

  it('returns 404 when commentId belongs to a different post or does not exist', async () => {
    const staff = await caller(['management']);
    const postA = await createPostRow(staff.userId, [{ kind: 'everyone' }]);
    const postB = await createPostRow(staff.userId, [{ kind: 'everyone' }]);
    const commentOnA = (
      await call('POST', `/api/posts/${postA}/comments`, staff, { body: 'No post A' })
    ).json<PostCommentResponse>();

    expect(
      (
        await call('PATCH', `/api/posts/${postB}/comments/${commentOnA.id}`, staff, {
          body: 'Troca',
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await call('DELETE', `/api/posts/${postB}/comments/${commentOnA.id}`, staff)).statusCode,
    ).toBe(404);
    expect(
      (await call('DELETE', `/api/posts/${postA}/comments/${UNKNOWN}`, staff)).statusCode,
    ).toBe(404);
  });
});

describe('Post comments API — closed comments (M8-D10)', () => {
  it('returns 409 comments_closed on POST, while GET and author delete keep working', async () => {
    const staff = await caller(['management']);
    const athlete = await athleteCaller();
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }], {
      commentsOpen: true,
    });

    const created = (
      await call('POST', `/api/posts/${postId}/comments`, athlete, { body: 'Antes de fechar' })
    ).json<PostCommentResponse>();

    // Close comments
    const closeRes = await call('DELETE', `/api/posts/${postId}/comments-open`, staff);
    expect(closeRes.statusCode).toBe(200);

    // POST now fails with 409 comments_closed for both family and staff
    const postAsAthlete = await call('POST', `/api/posts/${postId}/comments`, athlete, {
      body: 'Depois de fechar',
    });
    expect(postAsAthlete.statusCode).toBe(409);
    expect(errorOf(postAsAthlete).code).toBe('comments_closed');

    const postAsStaff = await call('POST', `/api/posts/${postId}/comments`, staff, {
      body: 'Gestão depois de fechar',
    });
    expect(postAsStaff.statusCode).toBe(409);
    expect(errorOf(postAsStaff).code).toBe('comments_closed');

    // Reading still works
    const listRes = await call('GET', `/api/posts/${postId}/comments`, athlete);
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json<PostCommentsListResponse>().items).toHaveLength(1);

    // Author's delete still works when comments are closed
    const delRes = await call('DELETE', `/api/posts/${postId}/comments/${created.id}`, athlete);
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json<PostCommentResponse>().body).toBeNull();
  });
});

describe('Post likes and comments API — audience and deleted post isolation (404)', () => {
  it('returns 404 to a guardian of an unrelated athlete on every like and comment route, leaving the DB unchanged', async () => {
    const staff = await caller(['management']);
    const athleteA = await athleteCaller();
    const athleteB = await athleteCaller();
    const guardianB = await guardianOf(athleteB.athleteId);

    const postId = await createPostRow(staff.userId, [
      { kind: 'athlete', athleteId: athleteA.athleteId },
    ]);
    const existingComment = (
      await call('POST', `/api/posts/${postId}/comments`, athleteA, { body: 'Privado A' })
    ).json<PostCommentResponse>();

    const routes: Array<{ method: string; url: string; payload?: object }> = [
      { method: 'PUT', url: `/api/posts/${postId}/like` },
      { method: 'DELETE', url: `/api/posts/${postId}/like` },
      { method: 'GET', url: `/api/posts/${postId}/comments` },
      { method: 'POST', url: `/api/posts/${postId}/comments`, payload: { body: 'Tentativa' } },
      {
        method: 'PATCH',
        url: `/api/posts/${postId}/comments/${existingComment.id}`,
        payload: { body: 'Tentativa' },
      },
      { method: 'DELETE', url: `/api/posts/${postId}/comments/${existingComment.id}` },
    ];

    for (const route of routes) {
      const response = await call(route.method, route.url, guardianB, route.payload);
      expect(response.statusCode, `${route.method} ${route.url}`).toBe(404);
    }

    expect(await db().select().from(postLikes).where(eq(postLikes.postId, postId))).toHaveLength(0);
    const commentsInDb = await db()
      .select()
      .from(postComments)
      .where(eq(postComments.postId, postId));
    expect(commentsInDb).toHaveLength(1);
    expect(commentsInDb[0]?.body).toBe('Privado A');
    expect(commentsInDb[0]?.deletedAt).toBeNull();
    expect(await commentAuditsFor(existingComment.id)).toHaveLength(0);
  });

  it('returns 404 on every like and comment route for a soft-deleted post', async () => {
    const staff = await caller(['management']);
    const postId = await createPostRow(staff.userId, [{ kind: 'everyone' }]);
    const comment = (
      await call('POST', `/api/posts/${postId}/comments`, staff, { body: 'Antes de excluir' })
    ).json<PostCommentResponse>();

    const delPost = await call('DELETE', `/api/posts/${postId}`, staff);
    expect(delPost.statusCode).toBe(204);

    const routes: Array<{ method: string; url: string; payload?: object }> = [
      { method: 'PUT', url: `/api/posts/${postId}/like` },
      { method: 'DELETE', url: `/api/posts/${postId}/like` },
      { method: 'GET', url: `/api/posts/${postId}/comments` },
      { method: 'POST', url: `/api/posts/${postId}/comments`, payload: { body: 'Novo' } },
      {
        method: 'PATCH',
        url: `/api/posts/${postId}/comments/${comment.id}`,
        payload: { body: 'Editado' },
      },
      { method: 'DELETE', url: `/api/posts/${postId}/comments/${comment.id}` },
    ];

    for (const route of routes) {
      const response = await call(route.method, route.url, staff, route.payload);
      expect(response.statusCode, `${route.method} ${route.url}`).toBe(404);
    }

    expect(await db().select().from(postLikes).where(eq(postLikes.postId, postId))).toHaveLength(0);
    const [commentRow] = await db()
      .select()
      .from(postComments)
      .where(eq(postComments.id, comment.id));
    expect(commentRow?.body).toBe('Antes de excluir');
    expect(commentRow?.deletedAt).toBeNull();
  });
});
