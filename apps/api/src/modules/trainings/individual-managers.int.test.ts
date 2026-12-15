import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  errorOf,
  feedbackFixtures,
  type AthleteCaller,
  type Caller,
} from '../../../test/helpers/feedback-fixtures.js';
import { fixtures, multipartForm } from '../../../test/helpers/files.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athletes,
  groupCoaches,
  groupMembers,
  trainingAssignments,
  trainingAssignmentExclusions,
  trainingFeedbacks,
  userRoles,
} from '../../db/schema/index.js';

// A switch to deny one action to one caller on one resource, so a test can prove which action,
// caller and resource a flag of the response is computed from. Off, `can()` is the real policy.
const policy = vi.hoisted(() => ({
  deny: null as null | ((userId: string, action: string, resource: unknown) => boolean),
}));
vi.mock('@escolinha/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@escolinha/shared')>();
  const realCan = actual.can as (actor: unknown, action: string, resource?: unknown) => boolean;
  const can = (actor: { userId: string } | null, action: string, resource?: unknown) =>
    actor !== null && policy.deny?.(actor.userId, action, resource) === true
      ? false
      : realCan(actor, action, resource);
  return { ...actual, can: can as typeof actual.can };
});

// DEV-184 (amends M5-D8, D10). Every coach who coaches the athlete today manages the athlete's
// individual assignments, whoever created them: read, edit, delete, answers, comments, the seen
// marker and "Minha semana". The restore guard counts copies against `customized` exclusions,
// and the assignment detail says where each personalized copy is. "Today" is 2026-12-01 in Rio
// Verde, in ISO week 2026-W49.

const NOW = new Date('2026-12-01T15:00:00Z');
const WEEK = '2026-W49';
const DATE = '2026-12-03';
const OTHER_DATE = '2026-12-04';
const COOKIE = 'jp_session';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

const f = feedbackFixtures(db, () => app, 'individual-managers');
const { call, caller, athleteCaller, createGroup, addMember, createTraining, insertAssignment } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => NOW });
});

afterEach(() => {
  policy.deny = null;
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

// Fixtures

async function addCoach(groupId: string, coach: Caller) {
  await db().insert(groupCoaches).values({ groupId, coachId: coach.coachId!, role: 'lead' });
}

async function removeCoach(groupId: string, coach: Caller) {
  await db()
    .delete(groupCoaches)
    .where(and(eq(groupCoaches.groupId, groupId), eq(groupCoaches.coachId, coach.coachId!)));
}

async function answer(assignmentId: string, athleteId: string) {
  await db()
    .insert(trainingFeedbacks)
    .values({ assignmentId, athleteId, completed: true, rpe: 6, comment: 'Cansado' });
}

async function customize(coach: Caller, assignmentId: string, athleteId: string) {
  const response = await call('POST', `/api/assignments/${assignmentId}/customize`, coach, {
    athleteId,
  });
  expect(response.statusCode).toBe(201);
  return response.json<{ trainingId: string; assignmentId: string }>();
}

const restore = (coach: Caller, assignmentId: string, athleteId: string) =>
  call('DELETE', `/api/assignments/${assignmentId}/exclusions/${athleteId}`, coach);

/**
 * One group coached by `creator` and `substitute`, with one member; a training assigned to the
 * group on `DATE`, which `creator` personalized for the member (`copy`). A coach of another group
 * (`outsider`) is ready for the denied cases.
 */
async function personalized() {
  const creator = await caller(['coach']);
  const substitute = await caller(['coach']);
  const outsider = await caller(['coach']);
  await createGroup(outsider);
  const groupId = await createGroup(creator);
  await addCoach(groupId, substitute);
  const member = await athleteCaller();
  await addMember(groupId, member.athleteId);
  const training = await createTraining(creator);
  const groupAssignment = await insertAssignment(
    training.id,
    { groupId },
    { date: DATE, createdBy: creator.userId },
  );
  const copy = await customize(creator, groupAssignment, member.athleteId);
  return { creator, substitute, outsider, groupId, member, training, groupAssignment, copy };
}

const weekIds = async (who: Caller) => {
  const response = await call('GET', `/api/assignments/week?week=${WEEK}`, who);
  expect(response.statusCode).toBe(200);
  return response.json<{ assignments: { id: string }[] }>().assignments.map((row) => row.id);
};

/** Closes the athlete's open memberships: they left every group on today's date. */
async function leaveGroups(athleteId: string) {
  await db()
    .update(groupMembers)
    .set({ leftAt: '2026-12-01' })
    .where(eq(groupMembers.athleteId, athleteId));
}

const readStatus = async (who: Caller, assignmentId: string) =>
  (await call('GET', `/api/assignments/${assignmentId}`, who)).statusCode;

// Tests

describe('every coach of the athlete manages their individual assignments', () => {
  it('lists the copy in the substitute coach\'s "Minha semana" and lets them open it', async () => {
    const { substitute, copy, groupAssignment } = await personalized();

    expect(await weekIds(substitute)).toEqual(
      expect.arrayContaining([copy.assignmentId, groupAssignment]),
    );
    expect(await readStatus(substitute, copy.assignmentId)).toBe(200);
    const seen = await call('POST', `/api/assignments/${copy.assignmentId}/seen`, substitute);
    expect(seen.statusCode).toBe(204);
  });

  it('lets the substitute read the answer, see it in the athlete week and comment', async () => {
    const { substitute, member, copy } = await personalized();
    await answer(copy.assignmentId, member.athleteId);

    const answers = await call('GET', `/api/assignments/${copy.assignmentId}/feedback`, substitute);
    expect(answers.statusCode).toBe(200);
    expect(answers.json<{ athleteId: string }[]>().map((row) => row.athleteId)).toEqual([
      member.athleteId,
    ]);

    const week = await call(
      'GET',
      `/api/athletes/${member.athleteId}/week?week=${WEEK}`,
      substitute,
    );
    const rows = week.json<{ assignments: { id: string; feedback: unknown }[] }>().assignments;
    expect(rows.find((row) => row.id === copy.assignmentId)?.feedback).toMatchObject({
      comment: 'Cansado',
    });

    const comments = `/api/assignments/${copy.assignmentId}/feedback/${member.athleteId}/comments`;
    const posted = await call('POST', comments, substitute, { body: 'Bom trabalho!' });
    expect(posted.statusCode).toBe(201);
    expect((await call('GET', comments, substitute)).statusCode).toBe(200);
  });

  it('lets the substitute edit and delete the copy', async () => {
    const { substitute, copy } = await personalized();
    const moved = await call('PATCH', `/api/assignments/${copy.assignmentId}`, substitute, {
      date: OTHER_DATE,
    });
    expect(moved.statusCode).toBe(200);
    const deleted = await call('DELETE', `/api/assignments/${copy.assignmentId}`, substitute);
    expect(deleted.statusCode).toBe(204);
  });

  it("keeps the copy's content to its owner: the substitute gets 403 editing it", async () => {
    const { substitute, copy } = await personalized();
    const response = await call('PUT', `/api/trainings/${copy.trainingId}/content`, substitute, {
      mode: 'prescribed',
      blocks: [],
    });
    expect(response.statusCode).toBe(403);
  });

  it('lets the substitute download the PDF of the copy', async () => {
    const creator = await caller(['coach']);
    const substitute = await caller(['coach']);
    const groupId = await createGroup(creator);
    await addCoach(groupId, substitute);
    const member = await athleteCaller();
    await addMember(groupId, member.athleteId);
    const created = await call('POST', '/api/trainings', creator, { title: 'PDF', mode: 'pdf' });
    const trainingId = created.json<{ id: string }>().id;
    const { payload, headers } = multipartForm([
      {
        name: 'file',
        filename: 'treino.pdf',
        content: fixtures.pdf(),
        contentType: 'application/pdf',
      },
    ]);
    const uploaded = await app.inject({
      method: 'PUT',
      url: `/api/trainings/${trainingId}/pdf`,
      headers: { ...headers, origin: TEST_APP_URL },
      payload,
      cookies: { [COOKIE]: creator.cookie },
    });
    expect(uploaded.statusCode).toBe(200);
    const groupAssignment = await insertAssignment(
      trainingId,
      { groupId },
      { date: DATE, createdBy: creator.userId },
    );
    const copy = await customize(creator, groupAssignment, member.athleteId);

    const pdf = await call('GET', `/api/trainings/${copy.trainingId}/pdf`, substitute);
    expect(pdf.statusCode).toBe(200);
  });

  it('answers 404 to a coach of another group on every route, changing nothing', async () => {
    const { outsider, member, copy } = await personalized();
    await answer(copy.assignmentId, member.athleteId);
    const base = `/api/assignments/${copy.assignmentId}`;
    const comments = `${base}/feedback/${member.athleteId}/comments`;
    const requests: [string, string, unknown?][] = [
      ['GET', base],
      ['PATCH', base, { date: OTHER_DATE }],
      ['DELETE', base],
      ['GET', `${base}/feedback`],
      ['GET', comments],
      ['POST', comments, { body: 'Olá' }],
      ['POST', `${base}/seen`],
    ];
    for (const [method, url, body] of requests) {
      const response = await call(method, url, outsider, body);
      expect(response.statusCode, `${method} ${url}`).toBe(404);
    }
    expect(await weekIds(outsider)).not.toContain(copy.assignmentId);
    expect(await readStatus(outsider, copy.assignmentId)).toBe(404);
  });

  it('takes the copy from a coach who stops coaching the athlete, but not from its creator', async () => {
    const { creator, substitute, groupId, copy } = await personalized();
    await removeCoach(groupId, substitute);
    await removeCoach(groupId, creator);

    expect(await readStatus(substitute, copy.assignmentId)).toBe(404);
    expect(await weekIds(substitute)).not.toContain(copy.assignmentId);
    expect(await readStatus(creator, copy.assignmentId)).toBe(200);
  });

  it('gives an ex-coach nothing, even while still listed on the group', async () => {
    const { substitute, copy } = await personalized();
    await db().delete(userRoles).where(eq(userRoles.userId, substitute.userId));

    expect(await readStatus(substitute, copy.assignmentId)).toBe(404);
  });

  it('never counts an inactive athlete as coached (M5-D1)', async () => {
    const { creator, substitute, member, copy } = await personalized();
    await db()
      .update(athletes)
      .set({ status: 'inactive' })
      .where(eq(athletes.id, member.athleteId));

    expect(await readStatus(substitute, copy.assignmentId)).toBe(404);
    expect(await readStatus(creator, copy.assignmentId)).toBe(200);
  });

  it('counts an athlete on leave as coached', async () => {
    const { substitute, member, copy } = await personalized();
    await db()
      .update(athletes)
      .set({ status: 'on_leave' })
      .where(eq(athletes.id, member.athleteId));

    expect(await readStatus(substitute, copy.assignmentId)).toBe(200);
  });
});

describe('restoring a customized athlete counts copies against exclusions', () => {
  /** The member is in two groups; both get the training on `DATE` and both personalized it. */
  async function twoGroups() {
    const base = await personalized();
    const otherGroup = await createGroup(base.creator);
    await addMember(otherGroup, base.member.athleteId);
    const otherAssignment = await insertAssignment(
      base.training.id,
      { groupId: otherGroup },
      { date: DATE, createdBy: base.creator.userId },
    );
    const otherCopy = await customize(base.creator, otherAssignment, base.member.athleteId);
    return { ...base, otherGroup, otherAssignment, otherCopy };
  }

  it('restores in the group whose copy was deleted while the other group keeps its copy', async () => {
    const { creator, member, groupAssignment, otherAssignment, copy } = await twoGroups();
    expect(
      (await call('DELETE', `/api/assignments/${copy.assignmentId}`, creator)).statusCode,
    ).toBe(204);

    expect((await restore(creator, groupAssignment, member.athleteId)).statusCode).toBe(204);
    // One copy left, one exclusion left: that one still guards the other group.
    const refused = await restore(creator, otherAssignment, member.athleteId);
    expect(refused.statusCode).toBe(409);
    expect(errorOf(refused).code).toBe('customized_training_exists');
  });

  it('refuses both restores while both copies are scheduled', async () => {
    const { creator, member, groupAssignment, otherAssignment } = await twoGroups();
    for (const id of [groupAssignment, otherAssignment]) {
      expect((await restore(creator, id, member.athleteId)).statusCode).toBe(409);
    }
  });

  // Each case adds one exclusion that must not count; with it counted the restore would pass.

  it("ignores another athlete's customized exclusion from the same assignment", async () => {
    const { creator, groupId, member, groupAssignment } = await personalized();
    const teammate = await athleteCaller();
    await addMember(groupId, teammate.athleteId);
    await customize(creator, groupAssignment, teammate.athleteId);

    expect((await restore(creator, groupAssignment, member.athleteId)).statusCode).toBe(409);
  });

  it('ignores a customized exclusion from the same training on another date', async () => {
    const { creator, groupId, member, training, groupAssignment } = await personalized();
    const later = await insertAssignment(
      training.id,
      { groupId },
      { date: OTHER_DATE, createdBy: creator.userId },
    );
    await customize(creator, later, member.athleteId);

    expect((await restore(creator, groupAssignment, member.athleteId)).statusCode).toBe(409);
  });

  it('ignores a customized exclusion from another training on the same date', async () => {
    const { creator, groupId, member, groupAssignment } = await personalized();
    const other = await createTraining(creator);
    const afternoon = await insertAssignment(
      other.id,
      { groupId },
      { date: DATE, createdBy: creator.userId },
    );
    await customize(creator, afternoon, member.athleteId);

    expect((await restore(creator, groupAssignment, member.athleteId)).statusCode).toBe(409);
  });

  it('ignores a manual exclusion from another group assignment of the training', async () => {
    const { creator, member, training, groupAssignment } = await personalized();
    const otherGroup = await createGroup(creator);
    await addMember(otherGroup, member.athleteId);
    const otherAssignment = await insertAssignment(
      training.id,
      { groupId: otherGroup },
      { date: DATE, createdBy: creator.userId },
    );
    const excluded = await call('POST', `/api/assignments/${otherAssignment}/exclusions`, creator, {
      athleteId: member.athleteId,
      reason: 'Viagem',
    });
    expect(excluded.statusCode).toBe(204);

    expect((await restore(creator, groupAssignment, member.athleteId)).statusCode).toBe(409);
  });

  it('ignores an exclusion row on an individual assignment of the training', async () => {
    const { creator, member, training, groupAssignment } = await personalized();
    // The API never writes one (exclusions are for group assignments); stored data might.
    const individual = await insertAssignment(
      training.id,
      { athleteId: member.athleteId },
      { date: DATE, createdBy: creator.userId },
    );
    await db()
      .insert(trainingAssignmentExclusions)
      .values({ assignmentId: individual, athleteId: member.athleteId, reason: 'customized' });

    expect((await restore(creator, groupAssignment, member.athleteId)).statusCode).toBe(409);
  });

  it("restores once the copy is deleted, even with another training's copy that day", async () => {
    const { creator, groupId, member, groupAssignment, copy } = await personalized();
    const other = await createTraining(creator);
    const afternoon = await insertAssignment(
      other.id,
      { groupId },
      { date: DATE, createdBy: creator.userId },
    );
    await customize(creator, afternoon, member.athleteId);
    expect(
      (await call('DELETE', `/api/assignments/${copy.assignmentId}`, creator)).statusCode,
    ).toBe(204);

    expect((await restore(creator, groupAssignment, member.athleteId)).statusCode).toBe(204);
  });

  it('lets the substitute coach delete the copy and then restore the athlete', async () => {
    const { substitute, member, groupAssignment, copy } = await personalized();
    expect(
      (await call('DELETE', `/api/assignments/${copy.assignmentId}`, substitute)).statusCode,
    ).toBe(204);
    expect((await restore(substitute, groupAssignment, member.athleteId)).statusCode).toBe(204);
  });

  it('serializes two restores of the same athlete in two groups: one copy left lets one through', async () => {
    const { creator, member, groupAssignment, otherAssignment, copy } = await twoGroups();
    expect(
      (await call('DELETE', `/api/assignments/${copy.assignmentId}`, creator)).statusCode,
    ).toBe(204);

    // A restore of the other group in flight: it locked its assignment and the athlete, as the
    // API does, and removed its exclusion, but has not committed yet.
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const holding = new Promise<void>((resolve) => (locked = resolve));
    const inFlight = db().transaction(async (tx) => {
      await tx.execute(
        sql`select id from training_assignments where id = ${otherAssignment} for update`,
      );
      await tx.execute(
        sql`select id from athletes where id = ${member.athleteId} for no key update`,
      );
      await tx
        .delete(trainingAssignmentExclusions)
        .where(
          and(
            eq(trainingAssignmentExclusions.assignmentId, otherAssignment),
            eq(trainingAssignmentExclusions.athleteId, member.athleteId),
          ),
        );
      locked();
      await released;
    });
    await holding;

    let settled = false;
    const response = restore(creator, groupAssignment, member.athleteId).finally(() => {
      settled = true;
    });
    // Wait until the restore either answers or blocks on a lock held by the open transaction.
    await vi.waitFor(
      async () => {
        if (settled) return;
        const [row] = await db().execute<{ n: number }>(
          sql`select count(*)::int as n from pg_stat_activity
              where wait_event_type = 'Lock' and datname = current_database()`,
        );
        if (!row || row.n === 0) throw new Error('not blocked yet');
      },
      { timeout: 5000, interval: 20 },
    );
    release();
    await inFlight;

    const result = await response;
    expect(result.statusCode).toBe(409);
    expect(errorOf(result).code).toBe('customized_training_exists');
  });
});

type Detail = {
  canUpdate: boolean;
  canDelete: boolean;
  hasFeedback: boolean;
  exclusions: {
    athleteId: string;
    reason: string | null;
    personalized: { assignmentId: string; hasFeedback: boolean; canOpen: boolean } | null;
  }[];
};

const detailOf = async (who: Caller, assignmentId: string) => {
  const response = await call('GET', `/api/assignments/${assignmentId}`, who);
  expect(response.statusCode).toBe(200);
  return response.json<Detail>();
};

const flagsOf = async (who: Caller, assignmentId: string) => {
  const { canUpdate, canDelete } = await detailOf(who, assignmentId);
  return { canUpdate, canDelete };
};

const BOTH = { canUpdate: true, canDelete: true };

describe('AssignmentDetail.canUpdate and canDelete: what the caller may do with it', () => {
  it("gives the substitute both rights on another coach's copy without answers", async () => {
    const { substitute, copy } = await personalized();
    expect(await flagsOf(substitute, copy.assignmentId)).toEqual(BOTH);
  });

  it('gives management both rights', async () => {
    const { copy, groupAssignment } = await personalized();
    const manager = await caller(['management']);
    expect(await flagsOf(manager, copy.assignmentId)).toEqual(BOTH);
    expect(await flagsOf(manager, groupAssignment)).toEqual(BOTH);
  });

  it('never reaches a coach of another group: the detail answers 404', async () => {
    const { outsider, copy } = await personalized();
    expect(await readStatus(outsider, copy.assignmentId)).toBe(404);
  });

  it('keeps the flags as the policy says after an answer; hasFeedback tells the panel', async () => {
    const { substitute, member, copy } = await personalized();
    await answer(copy.assignmentId, member.athleteId);
    const detail = await detailOf(substitute, copy.assignmentId);
    expect({ canUpdate: detail.canUpdate, canDelete: detail.canDelete }).toEqual(BOTH);
    expect(detail.hasFeedback).toBe(true);
    // The rule that refuses the change is unchanged (409 `assignment_has_feedback`).
    const refused = await call('DELETE', `/api/assignments/${copy.assignmentId}`, substitute);
    expect(refused.statusCode).toBe(409);
    expect(errorOf(refused).code).toBe('assignment_has_feedback');
  });

  const onlyFor =
    (userId: string, action: string, assignmentId: string) =>
    (who: string, asked: string, resource: unknown) =>
      who === userId &&
      asked === action &&
      (resource as { assignmentId?: string } | undefined)?.assignmentId === assignmentId;

  it('computes canUpdate from assignments.update, for the caller, on this assignment', async () => {
    const { creator, substitute, copy } = await personalized();
    policy.deny = onlyFor(substitute.userId, 'assignments.update', copy.assignmentId);

    expect(await flagsOf(substitute, copy.assignmentId)).toEqual({
      canUpdate: false,
      canDelete: true,
    });
    expect(await flagsOf(creator, copy.assignmentId)).toEqual(BOTH);
  });

  it('computes canDelete from assignments.delete, for the caller, on this assignment', async () => {
    const { creator, substitute, copy } = await personalized();
    policy.deny = onlyFor(substitute.userId, 'assignments.delete', copy.assignmentId);

    expect(await flagsOf(substitute, copy.assignmentId)).toEqual({
      canUpdate: true,
      canDelete: false,
    });
    expect(await flagsOf(creator, copy.assignmentId)).toEqual(BOTH);
  });
});

describe('AssignmentDetail.exclusions[].personalized', () => {
  const exclusionOf = async (who: Caller, assignmentId: string, athlete: AthleteCaller) => {
    const response = await call('GET', `/api/assignments/${assignmentId}`, who);
    expect(response.statusCode).toBe(200);
    return response.json<Detail>().exclusions.find((row) => row.athleteId === athlete.athleteId);
  };

  it('points at the copy, without and with an answer to it', async () => {
    const { substitute, member, groupAssignment, copy } = await personalized();
    expect(await exclusionOf(substitute, groupAssignment, member)).toMatchObject({
      reason: 'customized',
      personalized: { assignmentId: copy.assignmentId, hasFeedback: false },
    });

    await answer(copy.assignmentId, member.athleteId);
    expect((await exclusionOf(substitute, groupAssignment, member))?.personalized).toEqual({
      assignmentId: copy.assignmentId,
      hasFeedback: true,
      canOpen: true,
    });
  });

  it('is null once the copy is deleted, even while a teammate keeps theirs', async () => {
    const { creator, groupId, member, groupAssignment, copy } = await personalized();
    const teammate = await athleteCaller();
    await addMember(groupId, teammate.athleteId);
    await customize(creator, groupAssignment, teammate.athleteId);
    await call('DELETE', `/api/assignments/${copy.assignmentId}`, creator);

    expect((await exclusionOf(creator, groupAssignment, member))?.personalized).toBeNull();
  });

  it('is null when the copy was moved to another day', async () => {
    const { creator, member, groupAssignment, copy } = await personalized();
    await call('PATCH', `/api/assignments/${copy.assignmentId}`, creator, { date: OTHER_DATE });

    expect((await exclusionOf(creator, groupAssignment, member))?.personalized).toBeNull();
  });

  it('is null for a copy of another training that day', async () => {
    const { creator, groupId, member, groupAssignment, copy } = await personalized();
    const other = await createTraining(creator);
    const afternoon = await insertAssignment(
      other.id,
      { groupId },
      { date: DATE, createdBy: creator.userId },
    );
    await customize(creator, afternoon, member.athleteId);
    await call('DELETE', `/api/assignments/${copy.assignmentId}`, creator);

    expect((await exclusionOf(creator, groupAssignment, member))?.personalized).toBeNull();
  });

  it('is null for a manual exclusion, even with a copy of the training that day', async () => {
    const { creator, member, training } = await personalized();
    const otherGroup = await createGroup(creator);
    await addMember(otherGroup, member.athleteId);
    const otherAssignment = await insertAssignment(
      training.id,
      { groupId: otherGroup },
      { date: DATE, createdBy: creator.userId },
    );
    await call('POST', `/api/assignments/${otherAssignment}/exclusions`, creator, {
      athleteId: member.athleteId,
      reason: 'Viagem',
    });

    expect(await exclusionOf(creator, otherAssignment, member)).toMatchObject({
      reason: 'Viagem',
      personalized: null,
    });
  });

  it('says the substitute can open the copy while they coach the athlete', async () => {
    const { substitute, member, groupAssignment, copy } = await personalized();
    expect((await exclusionOf(substitute, groupAssignment, member))?.personalized).toEqual({
      assignmentId: copy.assignmentId,
      hasFeedback: false,
      canOpen: true,
    });
    expect(await readStatus(substitute, copy.assignmentId)).toBe(200);
  });

  it('says the substitute cannot open the copy once the athlete left the group', async () => {
    const { creator, substitute, member, groupAssignment, copy } = await personalized();
    await leaveGroups(member.athleteId);

    expect((await exclusionOf(substitute, groupAssignment, member))?.personalized).toEqual({
      assignmentId: copy.assignmentId,
      hasFeedback: false,
      canOpen: false,
    });
    expect(await readStatus(substitute, copy.assignmentId)).toBe(404);
    // The creator still manages the copy they made.
    expect((await exclusionOf(creator, groupAssignment, member))?.personalized?.canOpen).toBe(true);
    expect(await readStatus(creator, copy.assignmentId)).toBe(200);
  });

  it('says the substitute cannot open the copy of an inactive athlete', async () => {
    const { substitute, member, groupAssignment, copy } = await personalized();
    await db()
      .update(athletes)
      .set({ status: 'inactive' })
      .where(eq(athletes.id, member.athleteId));

    expect((await exclusionOf(substitute, groupAssignment, member))?.personalized?.canOpen).toBe(
      false,
    );
    expect(await readStatus(substitute, copy.assignmentId)).toBe(404);
  });

  it('computes canOpen from assignments.read on the copy, for the caller', async () => {
    const { creator, substitute, member, groupAssignment, copy } = await personalized();
    policy.deny = (who, action, resource) =>
      who === substitute.userId &&
      action === 'assignments.read' &&
      (resource as { assignmentId?: string } | undefined)?.assignmentId === copy.assignmentId;

    expect((await exclusionOf(substitute, groupAssignment, member))?.personalized?.canOpen).toBe(
      false,
    );
    expect((await exclusionOf(creator, groupAssignment, member))?.personalized?.canOpen).toBe(true);
  });

  it('points at a copy the caller can open when another copy that day is closed to them', async () => {
    // Two groups of the member get the training on a past date and both personalized it: the
    // first copy by `creator`, the second by `substitute`. The member then left both groups, so
    // the substitute no longer coaches them (a past copy does not count, M5-D1) and reads only
    // the copy they created.
    const { creator, substitute, member, training, groupAssignment, copy } = await personalized();
    const otherGroup = await createGroup(creator);
    await addCoach(otherGroup, substitute);
    await addMember(otherGroup, member.athleteId);
    const otherAssignment = await insertAssignment(
      training.id,
      { groupId: otherGroup },
      { date: DATE, createdBy: creator.userId },
    );
    const otherCopy = await customize(substitute, otherAssignment, member.athleteId);
    const ids = [groupAssignment, otherAssignment, copy.assignmentId, otherCopy.assignmentId];
    for (const id of ids) {
      await db()
        .update(trainingAssignments)
        .set({ date: '2026-11-30' })
        .where(eq(trainingAssignments.id, id));
    }
    await leaveGroups(member.athleteId);
    expect(await readStatus(substitute, copy.assignmentId)).toBe(404);
    expect(await readStatus(substitute, otherCopy.assignmentId)).toBe(200);

    expect((await exclusionOf(substitute, groupAssignment, member))?.personalized).toEqual({
      assignmentId: otherCopy.assignmentId,
      hasFeedback: false,
      canOpen: true,
    });
    // Each caller is pointed at one they can open: the creator reads both, the earliest wins.
    expect((await exclusionOf(creator, groupAssignment, member))?.personalized).toMatchObject({
      assignmentId: copy.assignmentId,
      canOpen: true,
    });
  });

  /** The member is in two groups; both get the training on `DATE` and both personalized it. */
  async function inTwoGroups() {
    const base = await personalized();
    const otherGroup = await createGroup(base.creator);
    await addMember(otherGroup, base.member.athleteId);
    const otherAssignment = await insertAssignment(
      base.training.id,
      { groupId: otherGroup },
      { date: DATE, createdBy: base.creator.userId },
    );
    const otherCopy = await customize(base.creator, otherAssignment, base.member.athleteId);
    return { ...base, otherAssignment, otherCopy };
  }

  // DEV-183: the restore is accepted when the copies are fewer than the customized exclusions, so
  // the exclusions of that athlete say "no copy" then, whichever group they belong to.
  it('is null in both groups once one of two copies is deleted, and the restore then passes', async () => {
    const { creator, member, groupAssignment, otherAssignment, copy, otherCopy } =
      await inTwoGroups();
    expect((await exclusionOf(creator, groupAssignment, member))?.personalized).toMatchObject({
      assignmentId: copy.assignmentId,
    });
    await call('DELETE', `/api/assignments/${copy.assignmentId}`, creator);

    expect((await exclusionOf(creator, groupAssignment, member))?.personalized).toBeNull();
    expect((await exclusionOf(creator, otherAssignment, member))?.personalized).toBeNull();

    expect((await restore(creator, groupAssignment, member.athleteId)).statusCode).toBe(204);
    // One copy and one exclusion are left: the copy guards the other group again.
    expect((await exclusionOf(creator, otherAssignment, member))?.personalized).toEqual({
      assignmentId: otherCopy.assignmentId,
      hasFeedback: false,
      canOpen: true,
    });
    expect((await restore(creator, otherAssignment, member.athleteId)).statusCode).toBe(409);
  });

  it('points at the copy in both groups while both copies are scheduled', async () => {
    const { creator, member, groupAssignment, otherAssignment, copy } = await inTwoGroups();

    for (const id of [groupAssignment, otherAssignment]) {
      expect((await exclusionOf(creator, id, member))?.personalized).toMatchObject({
        assignmentId: copy.assignmentId,
      });
    }
  });

  it('points at the earliest created copy when the caller may open several', async () => {
    const { creator, member, groupAssignment, copy, otherCopy } = await inTwoGroups();
    // Ids are random and the copies were made one after the other: make the creation order the
    // opposite of the insertion order, so only `created_at` can pick the right one.
    await db()
      .update(trainingAssignments)
      .set({ createdAt: new Date('2026-12-01T09:00:00Z') })
      .where(eq(trainingAssignments.id, otherCopy.assignmentId));
    await db()
      .update(trainingAssignments)
      .set({ createdAt: new Date('2026-12-01T10:00:00Z') })
      .where(eq(trainingAssignments.id, copy.assignmentId));

    expect((await exclusionOf(creator, groupAssignment, member))?.personalized).toMatchObject({
      assignmentId: otherCopy.assignmentId,
    });
  });

  it('never reaches the family: the athlete gets 404 on the detail', async () => {
    const { member, groupAssignment } = await personalized();
    expect(await readStatus(member, groupAssignment)).toBe(404);
  });
});
