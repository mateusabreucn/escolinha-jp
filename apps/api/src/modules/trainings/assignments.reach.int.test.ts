import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athletes,
  coaches,
  groupMembers,
  groups,
  people,
  trainingAssignmentExclusions,
  trainingAssignments,
  trainingFeedbacks,
  trainings,
} from '../../db/schema/index.js';
import { eq } from 'drizzle-orm';
import { assignmentsReaching, athletesReachedBy } from './assignments.repository.js';

// The reach function (M5-D9), called directly as M6 will: membership open on the assignment's
// date, minus exclusions, plus the individual target; `inactive` athletes only up to today.

const TODAY = '2026-12-01';
const DATE = '2026-12-10';

let database: TestDatabase;
let connection: DbConnection;
let trainingId: string;
const db = () => connection.db;

let registration = 1;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  const user = await createTestUser(db(), {
    email: 'alcance@example.org',
    password: 'Senha-Senha-1',
    roles: ['coach'],
  });
  const [coach] = await db().select().from(coaches).where(eq(coaches.userId, user.id));
  const [training] = await db()
    .insert(trainings)
    .values({ coachId: coach!.id, title: 'Treino', mode: 'prescribed' })
    .returning();
  trainingId = training!.id;
});

afterAll(async () => {
  await connection.close();
  await database.stop();
});

type Status = 'active' | 'on_leave' | 'inactive';

async function athlete(
  status: Status = 'active',
  options: { deleted?: boolean; fullName?: string } = {},
) {
  const [person] = await db()
    .insert(people)
    .values({
      fullName: options.fullName ?? `Atleta ${registration}`,
      deletedAt: options.deleted ? new Date('2026-11-01T12:00:00Z') : null,
    })
    .returning({ id: people.id });
  const [row] = await db()
    .insert(athletes)
    .values({
      personId: person!.id,
      registrationNumber: registration++,
      enrolledAt: '2026-01-01',
      status,
    })
    .returning({ id: athletes.id });
  return row!.id;
}

async function group(): Promise<string> {
  const [row] = await db()
    .insert(groups)
    .values({ name: `Grupo ${registration++}` })
    .returning({ id: groups.id });
  return row!.id;
}

async function stay(groupId: string, athleteId: string, joinedAt: string, leftAt?: string) {
  await db()
    .insert(groupMembers)
    .values({ groupId, athleteId, joinedAt, leftAt: leftAt ?? null });
}

async function assignTo(
  target: { groupId: string } | { athleteId: string },
  date: string = DATE,
): Promise<string> {
  const [row] = await db()
    .insert(trainingAssignments)
    .values({ trainingId, date, ...target })
    .returning({ id: trainingAssignments.id });
  return row!.id;
}

async function exclude(assignmentId: string, athleteId: string) {
  await db().insert(trainingAssignmentExclusions).values({ assignmentId, athleteId, reason: 'x' });
}

async function answer(assignmentId: string, athleteId: string) {
  await db().insert(trainingFeedbacks).values({ assignmentId, athleteId, completed: true });
}

const reachedIds = async (assignmentId: string) =>
  (await athletesReachedBy(db(), assignmentId, TODAY)).map((row) => row.athleteId);

interface ReachCase {
  name: string;
  /** Sets up one athlete and one assignment; answers both ids. */
  arrange: () => Promise<{ athleteId: string; assignmentId: string }>;
  reached: boolean;
}

async function memberCase(
  membership: { joinedAt: string; leftAt?: string },
  options: { status?: Status; date?: string; deleted?: boolean } = {},
) {
  const athleteId = await athlete(options.status, { deleted: options.deleted ?? false });
  const groupId = await group();
  await stay(groupId, athleteId, membership.joinedAt, membership.leftAt);
  const assignmentId = await assignTo({ groupId }, options.date ?? DATE);
  return { athleteId, assignmentId };
}

const cases: ReachCase[] = [
  {
    name: 'a member who joined on the date is reached',
    arrange: () => memberCase({ joinedAt: DATE }),
    reached: true,
  },
  {
    name: 'a member who joined the day after is not reached',
    arrange: () => memberCase({ joinedAt: '2026-12-11' }),
    reached: false,
  },
  {
    name: 'a member who left on the date is not reached',
    arrange: () => memberCase({ joinedAt: '2026-11-01', leftAt: DATE }),
    reached: false,
  },
  {
    name: 'a member who left the day after is reached',
    arrange: () => memberCase({ joinedAt: '2026-11-01', leftAt: '2026-12-11' }),
    reached: true,
  },
  {
    name: 'an excluded member is not reached',
    arrange: async () => {
      const arranged = await memberCase({ joinedAt: '2026-11-01' });
      await exclude(arranged.assignmentId, arranged.athleteId);
      return arranged;
    },
    reached: false,
  },
  {
    name: 'an exclusion on another assignment does not count',
    arrange: async () => {
      const arranged = await memberCase({ joinedAt: '2026-11-01' });
      const other = await assignTo({ athleteId: await athlete() });
      await exclude(other, arranged.athleteId);
      return arranged;
    },
    reached: true,
  },
  {
    name: 'the athlete of an individual assignment is reached',
    arrange: async () => {
      const athleteId = await athlete();
      return { athleteId, assignmentId: await assignTo({ athleteId }) };
    },
    reached: true,
  },
  {
    name: 'someone else is not reached by an individual assignment',
    arrange: async () => {
      const athleteId = await athlete();
      return { athleteId, assignmentId: await assignTo({ athleteId: await athlete() }) };
    },
    reached: false,
  },
  {
    name: 'an inactive member is reached on a past date',
    arrange: () =>
      memberCase({ joinedAt: '2026-11-01' }, { status: 'inactive', date: '2026-11-20' }),
    reached: true,
  },
  {
    name: 'an inactive member is reached today',
    arrange: () => memberCase({ joinedAt: '2026-11-01' }, { status: 'inactive', date: TODAY }),
    reached: true,
  },
  {
    name: 'an inactive member is not reached on a future date',
    arrange: () =>
      memberCase({ joinedAt: '2026-11-01' }, { status: 'inactive', date: '2026-12-02' }),
    reached: false,
  },
  {
    name: 'an inactive athlete is not reached by a future individual assignment',
    arrange: async () => {
      const athleteId = await athlete('inactive');
      return { athleteId, assignmentId: await assignTo({ athleteId }) };
    },
    reached: false,
  },
  {
    name: 'an inactive athlete is reached by a past individual assignment',
    arrange: async () => {
      const athleteId = await athlete('inactive');
      return { athleteId, assignmentId: await assignTo({ athleteId }, '2026-11-20') };
    },
    reached: true,
  },
  {
    name: 'a member on leave is reached on a future date',
    arrange: () => memberCase({ joinedAt: '2026-11-01' }, { status: 'on_leave' }),
    reached: true,
  },
  // DEV-181: an answer keeps the athlete reached, whatever happened to the membership after it.
  {
    name: 'a member who answered and then left before the date is reached',
    arrange: async () => {
      const arranged = await memberCase({ joinedAt: '2026-11-01' }, { date: TODAY });
      await answer(arranged.assignmentId, arranged.athleteId);
      await db()
        .update(groupMembers)
        .set({ leftAt: '2026-11-20' })
        .where(eq(groupMembers.athleteId, arranged.athleteId));
      return arranged;
    },
    reached: true,
  },
  {
    name: 'a member who answered and whose stay was deleted is reached',
    arrange: async () => {
      const arranged = await memberCase({ joinedAt: TODAY }, { date: TODAY });
      await answer(arranged.assignmentId, arranged.athleteId);
      await db().delete(groupMembers).where(eq(groupMembers.athleteId, arranged.athleteId));
      return arranged;
    },
    reached: true,
  },
  {
    // Undecided by the spec (an exclusion never follows an answer through the API: 409): the
    // exclusion keeps winning, as before DEV-181.
    name: 'an excluded athlete with an answer is not reached',
    arrange: async () => {
      const arranged = await memberCase({ joinedAt: '2026-11-01' }, { date: TODAY });
      await answer(arranged.assignmentId, arranged.athleteId);
      await exclude(arranged.assignmentId, arranged.athleteId);
      return arranged;
    },
    reached: false,
  },
  {
    name: 'an answer to another assignment does not reach',
    arrange: async () => {
      const athleteId = await athlete();
      const groupId = await group();
      const assignmentId = await assignTo({ groupId }, TODAY);
      await answer(await assignTo({ athleteId }, TODAY), athleteId);
      return { athleteId, assignmentId };
    },
    reached: false,
  },
  {
    name: 'an answer of an athlete whose person was deleted does not reach',
    arrange: async () => {
      const arranged = await memberCase({ joinedAt: '2026-11-01' }, { date: TODAY, deleted: true });
      await answer(arranged.assignmentId, arranged.athleteId);
      return arranged;
    },
    reached: false,
  },
  {
    name: 'a member whose person was deleted is not reached',
    arrange: () => memberCase({ joinedAt: '2026-11-01' }, { deleted: true }),
    reached: false,
  },
];

describe('athletesReachedBy', () => {
  it.each(cases)('$name', async ({ arrange, reached }) => {
    const { athleteId, assignmentId } = await arrange();
    expect((await reachedIds(assignmentId)).includes(athleteId)).toBe(reached);
    const reaching = await assignmentsReaching(db(), athleteId, '2026-11-01', '2026-12-31', TODAY);
    expect(reaching.map((row) => row.assignmentId).includes(assignmentId)).toBe(reached);
  });

  it('gives an athlete with two stays covering the date one row', async () => {
    const athleteId = await athlete();
    const groupId = await group();
    await stay(groupId, athleteId, '2026-11-01', '2026-12-20');
    await stay(groupId, athleteId, '2026-12-05');
    const assignmentId = await assignTo({ groupId });
    expect(await reachedIds(assignmentId)).toEqual([athleteId]);
  });

  it('lists every reached member by name, with name and status', async () => {
    const groupId = await group();
    // Inserted out of order: the rows come back by name.
    const second = await athlete('on_leave', { fullName: 'Bruno Lima' });
    const first = await athlete('active', { fullName: 'Ana Souza' });
    await stay(groupId, first, '2026-11-01');
    await stay(groupId, second, '2026-11-01');
    const assignmentId = await assignTo({ groupId });
    const rows = await athletesReachedBy(db(), assignmentId, TODAY);
    expect(rows).toEqual([
      { athleteId: first, fullName: 'Ana Souza', status: 'active' },
      { athleteId: second, fullName: 'Bruno Lima', status: 'on_leave' },
    ]);
  });

  it('gives nothing for an unknown assignment', async () => {
    expect(await reachedIds('00000000-0000-4000-8000-000000000000')).toEqual([]);
  });
});

describe('assignmentsReaching', () => {
  it('gives each assignment once, by date, for an athlete in two groups', async () => {
    const athleteId = await athlete();
    const first = await group();
    const second = await group();
    await stay(first, athleteId, '2026-11-01');
    await stay(second, athleteId, '2026-11-01');
    // A second, overlapping stay in the first group must not double its assignment.
    await stay(first, athleteId, '2026-10-01', '2026-12-31');
    const late = await assignTo({ groupId: first }, '2026-12-12');
    const early = await assignTo({ groupId: second }, '2026-12-08');
    const individual = await assignTo({ athleteId }, '2026-12-10');
    // Outside the range, and a group the athlete is not in.
    await assignTo({ groupId: first }, '2026-12-14');
    await assignTo({ groupId: await group() }, '2026-12-09');

    const rows = await assignmentsReaching(db(), athleteId, '2026-12-07', '2026-12-13', TODAY);

    expect(rows).toEqual([
      { assignmentId: early, date: '2026-12-08' },
      { assignmentId: individual, date: '2026-12-10' },
      { assignmentId: late, date: '2026-12-12' },
    ]);
  });

  it('includes both edges of the range', async () => {
    const athleteId = await athlete();
    const monday = await assignTo({ athleteId }, '2026-12-07');
    const sunday = await assignTo({ athleteId }, '2026-12-13');
    const rows = await assignmentsReaching(db(), athleteId, '2026-12-07', '2026-12-13', TODAY);
    expect(rows.map((row) => row.assignmentId)).toEqual([monday, sunday]);
  });
});
