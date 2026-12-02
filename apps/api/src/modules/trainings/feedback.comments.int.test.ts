import { Writable } from 'node:stream';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  errorOf,
  feedbackFixtures,
  type AthleteCaller,
  type Caller,
} from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  auditLogs,
  feedbackCommentReads,
  groupCoaches,
  trainingFeedbackComments,
  trainingFeedbacks,
  userRoles,
  users,
} from '../../db/schema/index.js';

// Comment rules (DEV-172, amending M5-D12, D14, D18, D23): who edits, deletes and posts in the
// thread under an answer, the edit and delete marks, and the audit history of the text.

const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const NOW = new Date('2026-12-01T15:00:00Z');
const WEEK = '2026-W49';
const TODAY = '2026-12-01';
const SECRET = 'texto-sigiloso-do-comentario';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const logLines: string[] = [];
const db = () => connection.db;

const f = feedbackFixtures(db, () => app, 'comments');
const { call, caller, athleteCaller, guardianOf, createAthlete, addMember, scenario } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({
    config: testConfig(database.url, { logLevel: 'debug' }),
    db: connection.db,
    now: () => NOW,
    logStream: new Writable({
      write(chunk: Buffer, _encoding, done) {
        logLines.push(chunk.toString('utf8'));
        done();
      },
    }),
  });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

// Helpers

interface CommentJson {
  id: string;
  author: { userId: string; name: string };
  body: string | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  canEdit: boolean;
  canDelete: boolean;
}

interface ThreadJson {
  canPost: boolean;
  comments: CommentJson[];
}

const feedbackUrl = (assignmentId: string, athleteId: string) =>
  `/api/assignments/${assignmentId}/feedback/${athleteId}`;
const commentsUrl = (assignmentId: string, athleteId: string) =>
  `${feedbackUrl(assignmentId, athleteId)}/comments`;

interface Thread {
  assignmentId: string;
  athleteId: string;
}

const post = (thread: Thread, who: Caller, body: string) =>
  call('POST', commentsUrl(thread.assignmentId, thread.athleteId), who, { body });

async function posted(thread: Thread, who: Caller, body: string): Promise<string> {
  const response = await post(thread, who, body);
  expect(response.statusCode).toBe(201);
  return response.json<CommentJson>().id;
}

const edit = (thread: Thread, who: Caller, id: string, body: string) =>
  call('PATCH', `${commentsUrl(thread.assignmentId, thread.athleteId)}/${id}`, who, { body });

const remove = (thread: Thread, who: Caller, id: string) =>
  call('DELETE', `${commentsUrl(thread.assignmentId, thread.athleteId)}/${id}`, who);

async function read(thread: Thread, who: Caller): Promise<ThreadJson> {
  const response = await call('GET', commentsUrl(thread.assignmentId, thread.athleteId), who);
  expect(response.statusCode).toBe(200);
  return response.json<ThreadJson>();
}

const byId = (thread: ThreadJson, id: string) => thread.comments.find((c) => c.id === id);

/** Every table a comment write may touch, to prove a refusal changed nothing. */
async function state() {
  const [comments, reads, audit] = await Promise.all([
    db().select().from(trainingFeedbackComments).orderBy(asc(trainingFeedbackComments.id)),
    db()
      .select()
      .from(feedbackCommentReads)
      .orderBy(asc(feedbackCommentReads.userId), asc(feedbackCommentReads.feedbackId)),
    db()
      .select({ n: sql<number>`count(*)::int` })
      .from(auditLogs),
  ]);
  return { comments, reads, audit };
}

async function commentRow(id: string) {
  const [row] = await db()
    .select()
    .from(trainingFeedbackComments)
    .where(eq(trainingFeedbackComments.id, id));
  return row;
}

async function auditOf(id: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'feedback_comment'), eq(auditLogs.entityId, id)))
    .orderBy(asc(auditLogs.id));
}

/** The member (with an active login) answered an assignment dated today. */
async function answered() {
  const context = await scenario(TODAY);
  const response = await call(
    'PUT',
    feedbackUrl(context.assignmentId, context.member.athleteId),
    context.member,
    { completed: true },
  );
  expect(response.statusCode).toBe(200);
  const thread: Thread = {
    assignmentId: context.assignmentId,
    athleteId: context.member.athleteId,
  };
  return { ...context, thread };
}

type LoginState = 'none' | 'invited' | 'inactive' | 'deleted' | 'active';

/**
 * An athlete in the scenario's group whose login is in `login` state, answered by a guardian.
 * `none`: no user at all; `invited`: invite not accepted; `inactive`: deactivated; `deleted`: the
 * user row soft-deleted; `active`: can log in.
 */
async function athleteWith(login: LoginState) {
  const context = await scenario(TODAY);
  let athleteId: string;
  if (login === 'none') {
    athleteId = await createAthlete();
  } else {
    const user = await createTestUser(db(), {
      email: `comments-athlete-${login}-${Date.now()}-${Math.random()}@example.org`,
      ...(login === 'invited' ? {} : { password: 'Senha-Senha-1' }),
      status: login === 'invited' ? 'invited' : login === 'inactive' ? 'inactive' : 'active',
    });
    if (login === 'deleted') {
      await db().update(users).set({ deletedAt: NOW }).where(eq(users.id, user.id));
    }
    athleteId = await createAthlete(user.personId);
  }
  await addMember(context.groupId, athleteId);
  const guardian = await guardianOf(athleteId);
  const answer = await call('PUT', feedbackUrl(context.assignmentId, athleteId), guardian, {
    completed: true,
  });
  expect(answer.statusCode).toBe(200);
  const thread: Thread = { assignmentId: context.assignmentId, athleteId };
  return { ...context, athleteId, guardian, thread };
}

// Tests

describe('authentication', () => {
  it.each([
    ['PATCH', `/api/assignments/${MISSING_ID}/feedback/${MISSING_ID}/comments/${MISSING_ID}`],
    ['DELETE', `/api/assignments/${MISSING_ID}/feedback/${MISSING_ID}/comments/${MISSING_ID}`],
  ])('%s %s answers 401 without a session', async (method, url) => {
    const before = await state();
    const response = await call(method, url, null, method === 'PATCH' ? { body: 'x' } : undefined);
    expect(response.statusCode).toBe(401);
    expect(await state()).toEqual(before);
  });
});

describe('the athlete edits and deletes their own comment', () => {
  it('edits before a coach reply: 200 with editedAt, audited with the previous text', async () => {
    const { member, thread } = await answered();
    const id = await posted(thread, member, 'Senti dor');
    const response = await edit(thread, member, id, '  Senti cansaço  ');
    expect(response.statusCode).toBe(200);
    const body = response.json<CommentJson>();
    expect(body).toMatchObject({ id, body: 'Senti cansaço', deletedAt: null });
    expect(body.editedAt).not.toBeNull();
    expect((await commentRow(id))?.body).toBe('Senti cansaço');

    const [entry, ...more] = await auditOf(id);
    expect(more).toEqual([]);
    expect(entry).toMatchObject({
      action: 'feedback_comment.update',
      actorUserId: member.userId,
      changes: { body: { before: 'Senti dor', after: 'Senti cansaço' } },
    });
  });

  it('deletes before a coach reply: 204, shown as deleted without a body, previous text audited', async () => {
    const { member, coach, thread } = await answered();
    const id = await posted(thread, member, 'Mensagem errada');
    const response = await remove(thread, member, id);
    expect(response.statusCode).toBe(204);

    const row = await commentRow(id);
    expect(row?.deletedAt).not.toBeNull();
    expect(row?.deletedBy).toBe(member.userId);
    expect(row?.body).toBe('');
    const [entry] = await auditOf(id);
    expect(entry).toMatchObject({
      action: 'feedback_comment.delete',
      actorUserId: member.userId,
      changes: { body: { before: 'Mensagem errada', after: null } },
    });

    for (const who of [member, coach]) {
      const shown = byId(await read(thread, who), id);
      expect(shown).toMatchObject({ id, body: null, canEdit: false, canDelete: false });
      expect(shown?.deletedAt).not.toBeNull();
      expect(shown?.author.userId).toBe(member.userId);
    }
  });

  it('answers 409 comment_locked after a coach reply, with nothing changed', async () => {
    const { member, coach, thread } = await answered();
    const id = await posted(thread, member, 'Pergunta');
    await posted(thread, coach, 'Resposta');
    const before = await state();
    const edited = await edit(thread, member, id, 'Outra pergunta');
    expect(edited.statusCode).toBe(409);
    expect(errorOf(edited).code).toBe('comment_locked');
    const deleted = await remove(thread, member, id);
    expect(deleted.statusCode).toBe(409);
    expect(errorOf(deleted).code).toBe('comment_locked');
    expect(await state()).toEqual(before);
    expect(byId(await read(thread, member), id)).toMatchObject({
      canEdit: false,
      canDelete: false,
    });
  });

  it('is locked by a management or admin reply too, and by a reply later deleted', async () => {
    for (const role of ['management', 'admin'] as const) {
      const { member, thread } = await answered();
      const id = await posted(thread, member, 'Pergunta');
      await posted(thread, await caller([role]), 'Resposta');
      expect((await edit(thread, member, id, 'x')).statusCode).toBe(409);
    }
    const { member, coach, thread } = await answered();
    const id = await posted(thread, member, 'Pergunta');
    const reply = await posted(thread, coach, 'Resposta');
    expect((await remove(thread, await caller(['management']), reply)).statusCode).toBe(204);
    expect(errorOf(await edit(thread, member, id, 'x')).code).toBe('comment_locked');
  });

  it('is locked by a reply from an ex-coach (the coaches row is kept, M5-D4)', async () => {
    const { member, coach, thread } = await answered();
    const id = await posted(thread, member, 'Pergunta');
    await posted(thread, coach, 'Resposta');
    await db().delete(userRoles).where(eq(userRoles.userId, coach.userId));
    expect(errorOf(await edit(thread, member, id, 'x')).code).toBe('comment_locked');
  });

  it('stays editable after a later comment of their own or of a guardian', async () => {
    const { thread, guardian } = await athleteWith('none');
    const second = await guardianOf(thread.athleteId);
    const id = await posted(thread, guardian, 'Primeira');
    await posted(thread, guardian, 'Segunda');
    await posted(thread, second, 'Do outro responsável');
    expect((await edit(thread, guardian, id, 'Primeira, corrigida')).statusCode).toBe(200);
  });

  it('is not locked by a guardian who was unlinked and holds no staff role', async () => {
    const { thread, guardian } = await athleteWith('none');
    const unlinked = await guardianOf(thread.athleteId);
    const id = await posted(thread, guardian, 'Pergunta');
    await posted(thread, unlinked, 'Comentário do outro responsável');
    await db()
      .delete(athleteGuardians)
      .where(
        and(
          eq(athleteGuardians.athleteId, thread.athleteId),
          eq(athleteGuardians.guardianPersonId, unlinked.personId),
        ),
      );
    expect((await edit(thread, guardian, id, 'Pergunta corrigida')).statusCode).toBe(200);
  });

  it('is not locked by a staff member who writes as family (management and guardian)', async () => {
    const { member, thread } = await answered();
    const mother = await caller(['management']);
    await db().insert(athleteGuardians).values({
      athleteId: member.athleteId,
      guardianPersonId: mother.personId,
      relationship: 'mother',
    });
    const id = await posted(thread, member, 'Pergunta');
    await posted(thread, mother, 'Comentário da mãe');
    expect((await edit(thread, member, id, 'Pergunta corrigida')).statusCode).toBe(200);
  });

  it('is locked by a reply from a coach who is a guardian of another athlete', async () => {
    const { member, coach, thread } = await answered();
    await db()
      .insert(athleteGuardians)
      .values({
        athleteId: await createAthlete(),
        guardianPersonId: coach.personId,
        relationship: 'father',
      });
    const id = await posted(thread, member, 'Pergunta');
    await posted(thread, coach, 'Resposta');
    const edited = await edit(thread, member, id, 'x');
    expect(edited.statusCode).toBe(409);
    expect(errorOf(edited).code).toBe('comment_locked');
  });

  it('is not locked by a staff reply in the thread of another athlete of the assignment', async () => {
    const { member, coach, groupId, assignmentId, thread } = await answered();
    const other = await athleteCaller();
    await addMember(groupId, other.athleteId);
    const answer = await call('PUT', feedbackUrl(assignmentId, other.athleteId), other, {
      completed: true,
    });
    expect(answer.statusCode).toBe(200);
    const id = await posted(thread, member, 'Pergunta');
    await posted({ assignmentId, athleteId: other.athleteId }, coach, 'Resposta para o outro');
    expect((await edit(thread, member, id, 'Pergunta corrigida')).statusCode).toBe(200);
    expect((await remove(thread, member, id)).statusCode).toBe(204);
  });

  it('is not locked by a later comment of their own when the athlete also holds the coach role', async () => {
    const { member, thread } = await answered();
    await db().insert(userRoles).values({ userId: member.userId, role: 'coach' });
    const id = await posted(thread, member, 'Primeira');
    await posted(thread, member, 'Segunda');
    expect((await edit(thread, member, id, 'Primeira, corrigida')).statusCode).toBe(200);
    expect((await remove(thread, member, id)).statusCode).toBe(204);
  });

  it('answers 409 comment_deleted to edit or delete a deleted comment', async () => {
    const { member, thread } = await answered();
    const id = await posted(thread, member, 'Oi');
    expect((await remove(thread, member, id)).statusCode).toBe(204);
    const before = await state();
    for (const who of [member, await caller(['management'])]) {
      const edited = await edit(thread, who, id, 'De volta');
      expect(edited.statusCode).toBe(409);
      expect(errorOf(edited).code).toBe('comment_deleted');
      const deleted = await remove(thread, who, id);
      expect(deleted.statusCode).toBe(409);
      expect(errorOf(deleted).code).toBe('comment_deleted');
    }
    expect(await state()).toEqual(before);
  });
});

describe('coaches edit and delete their own comments at any time', () => {
  it('edits and deletes after the athlete replied', async () => {
    const { member, coach, thread } = await answered();
    const first = await posted(thread, coach, 'Bom treino');
    const second = await posted(thread, coach, 'Descanse amanhã');
    await posted(thread, member, 'Obrigada');
    const edited = await edit(thread, coach, first, 'Ótimo treino');
    expect(edited.statusCode).toBe(200);
    expect(edited.json<CommentJson>().editedAt).not.toBeNull();
    expect((await remove(thread, coach, second)).statusCode).toBe(204);
    expect((await auditOf(first))[0]?.action).toBe('feedback_comment.update');
    expect((await auditOf(second))[0]?.action).toBe('feedback_comment.delete');
  });

  it('answers 404 once the coach no longer manages the assignment', async () => {
    const { coach, groupId, thread } = await answered();
    const id = await posted(thread, coach, 'Bom treino');
    await db().delete(groupCoaches).where(eq(groupCoaches.groupId, groupId));
    const before = await state();
    expect((await edit(thread, coach, id, 'x')).statusCode).toBe(404);
    expect((await remove(thread, coach, id)).statusCode).toBe(404);
    expect(await state()).toEqual(before);
  });

  it("answers 403 comment_not_author to a coach editing or deleting the athlete's comment", async () => {
    const { member, coach, thread } = await answered();
    const id = await posted(thread, member, 'Pergunta');
    const before = await state();
    for (const response of [await edit(thread, coach, id, 'x'), await remove(thread, coach, id)]) {
      expect(response.statusCode).toBe(403);
      expect(errorOf(response).code).toBe('comment_not_author');
    }
    expect(await state()).toEqual(before);
  });
});

describe('management and admin delete any comment, never edit one', () => {
  it.each(['management', 'admin'] as const)(
    "%s removes the athlete's comment after a reply and cannot edit it",
    async (role) => {
      const { member, coach, thread } = await answered();
      const staff = await caller([role]);
      const id = await posted(thread, member, SECRET);
      await posted(thread, coach, 'Resposta');
      const before = await state();
      const edited = await edit(thread, staff, id, 'Reescrito');
      expect(edited.statusCode).toBe(403);
      expect(errorOf(edited).code).toBe('comment_not_author');
      expect(await state()).toEqual(before);

      expect((await remove(thread, staff, id)).statusCode).toBe(204);
      const row = await commentRow(id);
      expect(row?.deletedBy).toBe(staff.userId);
      const [entry] = await auditOf(id);
      expect(entry).toMatchObject({
        action: 'feedback_comment.delete',
        actorUserId: staff.userId,
        changes: { body: { before: SECRET, after: null } },
      });
      expect(byId(await read(thread, member), id)?.body).toBeNull();
    },
  );

  it('edits its own comment at any time', async () => {
    const { member, thread } = await answered();
    const management = await caller(['management']);
    const id = await posted(thread, management, 'Acompanhando');
    await posted(thread, member, 'Ok');
    expect((await edit(thread, management, id, 'Acompanhando de perto')).statusCode).toBe(200);
  });
});

describe('guardians (DEV-172)', () => {
  it('reads (200) but may not post (403) when the athlete has an active login', async () => {
    const { member, thread } = await answered();
    const guardian = await guardianOf(member.athleteId);
    await posted(thread, member, 'Oi');
    const shown = await read(thread, guardian);
    expect(shown.canPost).toBe(false);
    expect(shown.comments).toHaveLength(1);
    const before = await state();
    const response = await post(thread, guardian, 'Posso comentar?');
    expect(response.statusCode).toBe(403);
    expect(errorOf(response).code).toBe('comment_read_only');
    expect(await state()).toEqual(before);
  });

  it('still submits and changes the answer itself', async () => {
    const { member, thread } = await answered();
    const guardian = await guardianOf(member.athleteId);
    const response = await call(
      'PUT',
      feedbackUrl(thread.assignmentId, thread.athleteId),
      guardian,
      {
        completed: false,
      },
    );
    expect(response.statusCode).toBe(200);
  });

  it.each(['none', 'invited', 'inactive', 'deleted'] as const)(
    'posts (201) when the athlete has no active login (%s)',
    async (login) => {
      const { guardian, thread } = await athleteWith(login);
      expect((await read(thread, guardian)).canPost).toBe(true);
      expect((await post(thread, guardian, 'Ele treinou bem')).statusCode).toBe(201);
    },
  );

  it('loses edit and delete of their comments once the athlete can log in', async () => {
    const { guardian, thread } = await athleteWith('invited');
    const id = await posted(thread, guardian, 'Comentário');
    await db()
      .update(users)
      .set({ status: 'active' })
      .where(
        sql`${users.personId} = (select person_id from athletes where id = ${thread.athleteId})`,
      );
    const before = await state();
    for (const response of [
      await edit(thread, guardian, id, 'x'),
      await remove(thread, guardian, id),
    ]) {
      expect(response.statusCode).toBe(403);
      expect(errorOf(response).code).toBe('comment_read_only');
    }
    expect(await state()).toEqual(before);
  });

  it('edits and deletes their own comment until a coach replies', async () => {
    const { guardian, coach, thread } = await athleteWith('none');
    const id = await posted(thread, guardian, 'Ele treinou bem');
    expect((await edit(thread, guardian, id, 'Ele treinou muito bem')).statusCode).toBe(200);
    await posted(thread, coach, 'Que ótimo');
    expect(errorOf(await edit(thread, guardian, id, 'x')).code).toBe('comment_locked');
    expect(errorOf(await remove(thread, guardian, id)).code).toBe('comment_locked');
  });
});

describe('what the caller may do, as the API reports it', () => {
  it('flags edit and delete per comment and posting per thread, computed by the write rules', async () => {
    const { member, coach, thread } = await answered();
    const guardian = await guardianOf(member.athleteId);
    const management = await caller(['management']);
    const mine = await posted(thread, member, 'Pergunta');
    const reply = await posted(thread, coach, 'Resposta');
    const later = await posted(thread, member, 'Obrigada');

    const forMember = await read(thread, member);
    expect(forMember.canPost).toBe(true);
    expect(byId(forMember, mine)).toMatchObject({ canEdit: false, canDelete: false });
    expect(byId(forMember, reply)).toMatchObject({ canEdit: false, canDelete: false });
    expect(byId(forMember, later)).toMatchObject({ canEdit: true, canDelete: true });

    const forCoach = await read(thread, coach);
    expect(forCoach.canPost).toBe(true);
    expect(byId(forCoach, reply)).toMatchObject({ canEdit: true, canDelete: true });
    expect(byId(forCoach, later)).toMatchObject({ canEdit: false, canDelete: false });

    const forManagement = await read(thread, management);
    expect(byId(forManagement, mine)).toMatchObject({ canEdit: false, canDelete: true });

    const forGuardian = await read(thread, guardian);
    expect(forGuardian.canPost).toBe(false);
    expect(forGuardian.comments.every((c) => !c.canEdit && !c.canDelete)).toBe(true);
  });

  it('answers the created and edited comment with the same flags', async () => {
    const { member, thread } = await answered();
    const created = await post(thread, member, 'Oi');
    expect(created.json<CommentJson>()).toMatchObject({
      body: 'Oi',
      editedAt: null,
      deletedAt: null,
      canEdit: true,
      canDelete: true,
    });
    expect(Object.keys(created.json<CommentJson>()).sort()).toEqual([
      'author',
      'body',
      'canDelete',
      'canEdit',
      'createdAt',
      'deletedAt',
      'editedAt',
      'id',
    ]);
  });
});

describe('refusals', () => {
  it('answers 404 to outsiders and for a comment of another thread, with nothing changed', async () => {
    const { member, thread } = await answered();
    const other = await answered();
    const id = await posted(thread, member, 'Oi');
    const elsewhere = await posted(other.thread, other.member, 'Outro');
    const before = await state();
    for (const who of [
      await athleteCaller(),
      await guardianOf(await createAthlete()),
      await caller(['coach']),
    ]) {
      expect((await edit(thread, who, id, 'x')).statusCode).toBe(404);
      expect((await remove(thread, who, id)).statusCode).toBe(404);
    }
    expect((await edit(thread, member, elsewhere, 'x')).statusCode).toBe(404);
    expect((await remove(thread, member, elsewhere)).statusCode).toBe(404);
    expect((await edit(thread, member, MISSING_ID, 'x')).statusCode).toBe(404);
    expect(await state()).toEqual(before);
  });

  it.each([
    ['blank', '   '],
    ['2001 characters', 'a'.repeat(2001)],
  ])('answers 400 for a %s body', async (_name, text) => {
    const { member, thread } = await answered();
    const id = await posted(thread, member, 'Oi');
    const before = await state();
    expect((await edit(thread, member, id, text)).statusCode).toBe(400);
    expect(await state()).toEqual(before);
  });
});

describe('unread counts and deleted comments (M5-D22)', () => {
  async function athleteUnread(who: AthleteCaller, assignmentId: string) {
    const response = await call('GET', `/api/athletes/${who.athleteId}/week?week=${WEEK}`, who);
    expect(response.statusCode).toBe(200);
    return response
      .json<{ assignments: { id: string; unreadComments: number }[] }>()
      .assignments.find((row) => row.id === assignmentId)?.unreadComments;
  }

  it('does not count a deleted comment, and an edit does not make one unread again', async () => {
    const { member, coach, thread, assignmentId } = await answered();
    const first = await posted(thread, coach, 'Resposta 1');
    const second = await posted(thread, coach, 'Resposta 2');
    expect(await athleteUnread(member, assignmentId)).toBe(2);
    expect((await remove(thread, coach, second)).statusCode).toBe(204);
    expect(await athleteUnread(member, assignmentId)).toBe(1);

    await read(thread, member);
    expect(await athleteUnread(member, assignmentId)).toBe(0);
    expect((await edit(thread, coach, first, 'Resposta 1, corrigida')).statusCode).toBe(200);
    expect(await athleteUnread(member, assignmentId)).toBe(0);

    await read(thread, coach);
    await posted(thread, member, 'Oi');
    const id = await posted(thread, member, 'Apagar');
    await remove(thread, member, id);
    const answers = (await call('GET', `/api/assignments/${assignmentId}/feedback`, coach)).json<
      { athleteId: string; unreadComments: number }[]
    >();
    expect(answers.find((row) => row.athleteId === member.athleteId)?.unreadComments).toBe(1);
  });
});

describe('comment text reaches the audit log only (M5-D14 exception, DEV-172)', () => {
  it('keeps the text out of the application log and error messages', async () => {
    const { member, coach, thread } = await answered();
    logLines.length = 0;
    const id = await posted(thread, member, `${SECRET}-1`);
    expect((await edit(thread, member, id, `${SECRET}-2`)).statusCode).toBe(200);
    await posted(thread, coach, `${SECRET}-coach`);
    const locked = await edit(thread, member, id, `${SECRET}-3`);
    expect(locked.statusCode).toBe(409);
    expect(locked.body).not.toContain(SECRET);
    const tooLong = await edit(thread, member, id, `${SECRET}${'a'.repeat(2001)}`);
    expect(tooLong.statusCode).toBe(400);
    expect(tooLong.body).not.toContain(SECRET);
    expect((await remove(thread, await caller(['management']), id)).statusCode).toBe(204);

    const log = logLines.join('');
    expect(log).toContain(id);
    expect(log).not.toContain(SECRET);
    const audit = JSON.stringify(await auditOf(id));
    expect(audit).toContain(`${SECRET}-1`);
    expect(audit).toContain(`${SECRET}-2`);
  });

  it('shows the audit rows to admin only, as before', async () => {
    const { member, thread } = await answered();
    const id = await posted(thread, member, 'Oi');
    await edit(thread, member, id, 'Olá');
    const url = '/api/audit-logs?entity=feedback_comment';
    for (const role of ['management', 'coach'] as const) {
      expect((await call('GET', url, await caller([role]))).statusCode).toBe(403);
    }
    expect((await call('GET', url, member)).statusCode).toBe(403);
    const admin = await call('GET', url, await caller(['admin']));
    expect(admin.statusCode).toBe(200);
    expect(admin.body).toContain(id);
  });
});

it('keeps the answer row untouched by comment edits and deletes', async () => {
  const { member, thread } = await answered();
  const [before] = await db()
    .select()
    .from(trainingFeedbacks)
    .where(eq(trainingFeedbacks.athleteId, member.athleteId));
  const id = await posted(thread, member, 'Oi');
  await edit(thread, member, id, 'Olá');
  await remove(thread, member, id);
  const [after] = await db()
    .select()
    .from(trainingFeedbacks)
    .where(eq(trainingFeedbacks.athleteId, member.athleteId));
  expect(after).toEqual(before);
});
