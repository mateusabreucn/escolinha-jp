import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbConnection } from '../client.js';
import { runMigrations } from '../migrate.js';

// DEV-324: `training_views` goes from (user, assignment) to (user, assignment, athlete). The
// rows that exist are kept: each one is written again for the athletes it could have covered.

const drizzleFolder = fileURLToPath(new URL('../../../drizzle', import.meta.url));
/** Journal entries that existed before the per-athlete marker migration (0000..0013). */
const BEFORE_PER_ATHLETE = 14;

type Query = ReturnType<typeof sql>;

describe('per-athlete training_views migration on a database with seen markers', () => {
  let container: StartedPostgreSqlContainer;
  let connection: DbConnection;
  const run = (query: Query) => connection.db.execute(query);
  const id = async (query: Query): Promise<string> => String((await run(query))[0]!.id);
  let counter = 0;

  const newPerson = () =>
    id(sql`insert into people (full_name) values (${`Person ${++counter}`}) returning id`);
  const newUser = async () => {
    const person = await newPerson();
    const user = await id(
      sql`insert into users (person_id, email)
          values (${person}, ${`user${++counter}@example.com`}) returning id`,
    );
    return { user, person };
  };
  const newAthlete = async (person?: string) =>
    id(
      sql`insert into athletes (person_id, registration_number, enrolled_at)
          values (${person ?? (await newPerson())}, nextval('athlete_registration_seq'),
                  '2026-01-01') returning id`,
    );
  const guard = (athlete: string, person: string) =>
    run(
      sql`insert into athlete_guardians (athlete_id, guardian_person_id, relationship)
          values (${athlete}, ${person}, 'mother')`,
    );
  const member = (group: string, athlete: string) =>
    run(
      sql`insert into group_members (group_id, athlete_id, joined_at)
          values (${group}, ${athlete}, '2026-11-01')`,
    );
  const view = (user: string, assignment: string, seenAt: string) =>
    run(
      sql`insert into training_views (user_id, assignment_id, seen_at)
          values (${user}, ${assignment}, ${seenAt})`,
    );

  const S = {
    group: '',
    emptyGroup: '',
    ownerUser: '',
    ownAthlete: '',
    guardianUser: '',
    first: '',
    second: '',
    coachUser: '',
    excluded: '',
    groupAssignment: '',
    directAssignment: '',
    emptyAssignment: '',
  };

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine').start();
    const url = container.getConnectionUri();
    const workDir = await mkdtemp(join(tmpdir(), 'pre-per-athlete-views-'));
    await cp(drizzleFolder, workDir, { recursive: true });
    const journalPath = join(workDir, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: unknown[] };
    journal.entries = journal.entries.slice(0, BEFORE_PER_ATHLETE);
    await writeFile(journalPath, JSON.stringify(journal));
    connection = createDb(url);
    await migrate(connection.db, { migrationsFolder: workDir });
    await rm(workDir, { recursive: true, force: true });

    const owner = await newUser();
    const guardian = await newUser();
    const coach = await newUser();
    S.ownerUser = owner.user;
    S.guardianUser = guardian.user;
    S.coachUser = coach.user;
    S.ownAthlete = await newAthlete(owner.person);
    S.first = await newAthlete();
    S.second = await newAthlete();
    S.excluded = await newAthlete();
    await guard(S.first, guardian.person);
    await guard(S.second, guardian.person);
    S.group = await id(sql`insert into groups (name) values ('Group A') returning id`);
    S.emptyGroup = await id(sql`insert into groups (name) values ('Empty') returning id`);
    for (const athlete of [S.ownAthlete, S.first, S.second, S.excluded]) {
      await member(S.group, athlete);
    }
    const coachRow = await id(
      sql`insert into coaches (user_id) values (${coach.user}) returning id`,
    );
    const training = await id(
      sql`insert into trainings (coach_id, title, mode)
          values (${coachRow}, 'Training', 'prescribed') returning id`,
    );
    S.groupAssignment = await id(
      sql`insert into training_assignments (training_id, group_id, date)
          values (${training}, ${S.group}, '2026-12-07') returning id`,
    );
    S.directAssignment = await id(
      sql`insert into training_assignments (training_id, athlete_id, date)
          values (${training}, ${S.ownAthlete}, '2026-12-08') returning id`,
    );
    S.emptyAssignment = await id(
      sql`insert into training_assignments (training_id, group_id, date)
          values (${training}, ${S.emptyGroup}, '2026-12-09') returning id`,
    );
    await run(
      sql`insert into training_assignment_exclusions (assignment_id, athlete_id)
          values (${S.groupAssignment}, ${S.excluded})`,
    );
    await view(S.ownerUser, S.groupAssignment, '2026-12-07T10:00:00Z');
    await view(S.guardianUser, S.groupAssignment, '2026-12-07T11:00:00Z');
    await view(S.coachUser, S.groupAssignment, '2026-12-07T12:00:00Z');
    await view(S.guardianUser, S.directAssignment, '2026-12-08T10:00:00Z');
    await view(S.ownerUser, S.emptyAssignment, '2026-12-09T10:00:00Z');

    await runMigrations(url);
  }, 120_000);

  afterAll(async () => {
    await connection.close();
    await container.stop();
  });

  const markers = async () => {
    const rows = await run(
      sql`select user_id, assignment_id, athlete_id, seen_at from training_views
          order by assignment_id, user_id, athlete_id`,
    );
    return rows.map((row) => ({
      user: String(row.user_id),
      assignment: String(row.assignment_id),
      athlete: String(row.athlete_id),
      seenAt: new Date(String(row.seen_at)).toISOString(),
    }));
  };
  const athletesOf = async (user: string, assignment: string) =>
    (await markers())
      .filter((row) => row.user === user && row.assignment === assignment)
      .map((row) => row.athlete)
      .sort();

  it('writes an athlete’s own marker for that athlete only', async () => {
    expect(await athletesOf(S.ownerUser, S.groupAssignment)).toEqual([S.ownAthlete]);
  });

  it('writes a guardian’s marker for each child the assignment reaches', async () => {
    expect(await athletesOf(S.guardianUser, S.groupAssignment)).toEqual([S.first, S.second].sort());
  });

  it('writes a manager’s marker for every athlete reached, leaving out the excluded one', async () => {
    expect(await athletesOf(S.coachUser, S.groupAssignment)).toEqual(
      [S.ownAthlete, S.first, S.second].sort(),
    );
  });

  it('writes a marker on a direct assignment for the athlete it reaches, even for a non-family user', async () => {
    expect(await athletesOf(S.guardianUser, S.directAssignment)).toEqual([S.ownAthlete]);
  });

  it('keeps when each marker was written', async () => {
    const rows = (await markers()).filter((row) => row.user === S.guardianUser);
    for (const row of rows.filter((entry) => entry.assignment === S.groupAssignment)) {
      expect(row.seenAt).toBe('2026-12-07T11:00:00.000Z');
    }
  });

  it('drops a marker whose assignment reaches nobody, as there is no athlete to show it on', async () => {
    expect(await athletesOf(S.ownerUser, S.emptyAssignment)).toEqual([]);
  });

  it('keeps no row without an athlete and refuses a second row for the same triple', async () => {
    const nulls = await run(
      sql`select count(*)::int as n from training_views where athlete_id is null`,
    );
    expect(nulls[0]).toEqual({ n: 0 });
    await expect(
      run(
        sql`insert into training_views (user_id, assignment_id, athlete_id)
            values (${S.ownerUser}, ${S.groupAssignment}, ${S.ownAthlete})`,
      ),
    ).rejects.toThrow();
  });
});
