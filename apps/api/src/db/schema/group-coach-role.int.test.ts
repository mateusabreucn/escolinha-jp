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

// DEV-321: `group_coaches.role` (and its enum `group_coach_role`) is unused since every coach of
// a group has the same rights (DEV-181). The migration drops both and keeps every coach link.

const drizzleFolder = fileURLToPath(new URL('../../../drizzle', import.meta.url));
/** Journal entries that existed before the drop migration (0000..0014). */
const BEFORE_DROP = 15;

type Query = ReturnType<typeof sql>;

describe('drop group_coaches.role migration on a database with coach rows', () => {
  let container: StartedPostgreSqlContainer;
  let connection: DbConnection;
  const run = (query: Query) => connection.db.execute(query);
  const id = async (query: Query): Promise<string> => String((await run(query))[0]!.id);
  let counter = 0;

  const newUser = async () => {
    const person = await id(
      sql`insert into people (full_name) values (${`Person ${++counter}`}) returning id`,
    );
    return id(
      sql`insert into users (person_id, email)
          values (${person}, ${`coach${++counter}@example.com`}) returning id`,
    );
  };

  const S = {
    groupA: '',
    groupB: '',
    coachLead: '',
    coachAssistant: '',
    coachOnlyB: '',
  };

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine').start();
    const url = container.getConnectionUri();
    const workDir = await mkdtemp(join(tmpdir(), 'pre-group-coach-role-'));
    await cp(drizzleFolder, workDir, { recursive: true });
    const journalPath = join(workDir, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: unknown[] };
    journal.entries = journal.entries.slice(0, BEFORE_DROP);
    await writeFile(journalPath, JSON.stringify(journal));
    connection = createDb(url);
    await migrate(connection.db, { migrationsFolder: workDir });
    await rm(workDir, { recursive: true, force: true });

    const leadUser = await newUser();
    const assistantUser = await newUser();
    const onlyBUser = await newUser();
    S.coachLead = await id(sql`insert into coaches (user_id) values (${leadUser}) returning id`);
    S.coachAssistant = await id(
      sql`insert into coaches (user_id) values (${assistantUser}) returning id`,
    );
    S.coachOnlyB = await id(sql`insert into coaches (user_id) values (${onlyBUser}) returning id`);
    S.groupA = await id(sql`insert into groups (name) values ('Group A') returning id`);
    S.groupB = await id(sql`insert into groups (name) values ('Group B') returning id`);
    await run(
      sql`insert into group_coaches (group_id, coach_id, role) values
          (${S.groupA}, ${S.coachLead}, 'lead'),
          (${S.groupA}, ${S.coachAssistant}, 'assistant'),
          (${S.groupB}, ${S.coachOnlyB}, 'assistant')`,
    );

    await runMigrations(url);
  }, 120_000);

  afterAll(async () => {
    await connection.close();
    await container.stop();
  });

  it('drops the role column of group_coaches', async () => {
    const rows = await run(
      sql`select column_name from information_schema.columns
          where table_schema = 'public' and table_name = 'group_coaches' and column_name = 'role'`,
    );
    expect(rows).toHaveLength(0);
  });

  it('drops the group_coach_role enum, as nothing else uses it', async () => {
    const rows = await run(sql`select typname from pg_type where typname = 'group_coach_role'`);
    expect(rows).toHaveLength(0);
  });

  it('keeps every coach link of every group', async () => {
    const rows = await run(
      sql`select group_id, coach_id from group_coaches order by group_id, coach_id`,
    );
    const links = rows.map((row) => `${String(row.group_id)}:${String(row.coach_id)}`).sort();
    expect(links).toEqual(
      [
        `${S.groupA}:${S.coachLead}`,
        `${S.groupA}:${S.coachAssistant}`,
        `${S.groupB}:${S.coachOnlyB}`,
      ].sort(),
    );
  });
});
