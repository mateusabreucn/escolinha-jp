import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { POST_TARGET_KINDS, POST_TARGET_ROLES, POST_TYPES } from '@escolinha/shared';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createDb, type DbConnection } from '../client.js';
import { runMigrations } from '../migrate.js';

const drizzleFolder = fileURLToPath(new URL('../../../drizzle', import.meta.url));
/** Journal entries that existed before the M8 S1 feed migration (0000..0010). */
const BEFORE_S1 = 11;
const UNKNOWN = '99999999-9999-4999-8999-999999999999';
const NOW = '2026-12-10T12:00:00Z';
const LATER = '2026-12-15T18:00:00Z';

const S1_TABLES = [
  'posts',
  'post_targets',
  'post_images',
  'poll_options',
  'poll_votes',
  'post_likes',
  'post_comments',
  'feed_reads',
] as const;

type Query = ReturnType<typeof sql>;

/** The driver error behind a rejected statement: SQLSTATE and the constraint that fired. */
async function violation(
  promise: PromiseLike<unknown>,
): Promise<{ code: string | undefined; constraint: string | undefined }> {
  try {
    await promise;
  } catch (error) {
    const cause = (error as { cause?: { code?: string; constraint_name?: string } }).cause;
    return { code: cause?.code, constraint: cause?.constraint_name };
  }
  throw new Error('expected the statement to be rejected');
}

const builders = (connection: DbConnection) => {
  const run = (query: Query) => connection.db.execute(query);
  const id = async (query: Query): Promise<string> => String((await run(query))[0]!.id);
  let counter = 0;

  const newPerson = () =>
    id(sql`insert into people (full_name) values (${`Person ${++counter}`}) returning id`);
  const newUser = async () =>
    id(
      sql`insert into users (person_id, email)
          values (${await newPerson()}, ${`user${++counter}@example.com`}) returning id`,
    );
  const newAthlete = async () => {
    const person = await newPerson();
    return id(
      sql`insert into athletes (person_id, registration_number, enrolled_at)
          values (${person}, nextval('athlete_registration_seq'), '2026-01-01') returning id`,
    );
  };
  const newGroup = () =>
    id(sql`insert into groups (name) values (${`Group ${++counter}`}) returning id`);
  const newFile = (kind: string) =>
    id(
      sql`insert into files (storage_key, bucket, original_name, mime_type, size_bytes, kind)
          values (${`files/${crypto.randomUUID()}`}, 'private', 'photo.jpg', 'image/jpeg', 10,
                  ${kind}) returning id`,
    );

  return { run, id, newUser, newAthlete, newGroup, newFile };
};

describe('M8 S1 feed migration on a database with existing rows', () => {
  let container: StartedPostgreSqlContainer;
  let connection: DbConnection;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine').start();
    const url = container.getConnectionUri();
    const workDir = await mkdtemp(join(tmpdir(), 'pre-m8-s1-migrations-'));
    await cp(drizzleFolder, workDir, { recursive: true });
    const journalPath = join(workDir, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: unknown[] };
    journal.entries = journal.entries.slice(0, BEFORE_S1);
    await writeFile(journalPath, JSON.stringify(journal));

    connection = createDb(url);
    await migrate(connection.db, { migrationsFolder: workDir });
    await rm(workDir, { recursive: true, force: true });
    const { newFile } = builders(connection);
    await newFile('athlete_photo');

    await runMigrations(url);
  }, 120_000);
  afterAll(async () => {
    await connection.close();
    await container.stop();
  });

  const run = (query: Query) => connection.db.execute(query);

  it('keeps existing files and accepts post_image once the migration has committed', async () => {
    const { newFile } = builders(connection);

    await newFile('post_image');

    const rows = await run(sql`select count(*)::int as n from files`);
    expect(rows[0]).toEqual({ n: 2 });
  });

  it('backfills no feed data', async () => {
    for (const table of S1_TABLES) {
      const rows = await run(sql`select count(*)::int as n from ${sql.identifier(table)}`);
      expect(rows[0], table).toEqual({ n: 0 });
    }
  });
});

describe('M8 S1 feed schema', () => {
  let database: TestDatabase;
  let connection: DbConnection;
  let db: ReturnType<typeof builders>;

  let userId: string;
  let otherUserId: string;
  let athleteId: string;
  let groupId: string;
  let postId: string;
  let pollPostId: string;
  let pollOptionId: string;
  let pollOption2Id: string;
  let postImageFileId: string;

  const run = (query: Query) => connection.db.execute(query);

  const insertPost = (
    values: {
      type?: string;
      title?: string;
      body?: string | null;
      authorUserId?: string;
      important?: boolean;
      pinnedAt?: string | null;
      pinnedBy?: string | null;
      isPublic?: boolean;
      commentsOpen?: boolean;
      pollMultiple?: boolean | null;
      pollClosesAt?: string | null;
      pollClosedAt?: string | null;
      deletedAt?: string | null;
      deletedBy?: string | null;
    } = {},
  ) => {
    const type = values.type ?? 'notice';
    const body = values.body !== undefined ? values.body : type === 'poll' ? null : 'Texto';
    const pollMultiple =
      values.pollMultiple !== undefined ? values.pollMultiple : type === 'poll' ? false : null;
    return run(
      sql`insert into posts (type, title, body, author_user_id, important, pinned_at, pinned_by,
                             is_public, comments_open, poll_multiple, poll_closes_at,
                             poll_closed_at, deleted_at, deleted_by)
          values (${type}, ${values.title ?? 'Aviso'}, ${body}, ${values.authorUserId ?? userId},
                  ${values.important ?? false}, ${values.pinnedAt ?? null},
                  ${values.pinnedBy ?? null}, ${values.isPublic ?? false},
                  ${values.commentsOpen ?? true}, ${pollMultiple}, ${values.pollClosesAt ?? null},
                  ${values.pollClosedAt ?? null}, ${values.deletedAt ?? null},
                  ${values.deletedBy ?? null})
          returning id`,
    );
  };
  const newPost = async (type = 'notice') => String((await insertPost({ type }))[0]!.id);

  const insertTarget = (values: {
    postId?: string;
    kind: string;
    role?: string | null;
    groupId?: string | null;
    athleteId?: string | null;
  }) =>
    run(
      sql`insert into post_targets (post_id, kind, role, group_id, athlete_id)
          values (${values.postId ?? postId}, ${values.kind}, ${values.role ?? null},
                  ${values.groupId ?? null}, ${values.athleteId ?? null})
          returning id`,
    );

  const insertImage = async (values: {
    postId?: string;
    fileId?: string;
    position?: number;
    caption?: string | null;
  }) =>
    run(
      sql`insert into post_images (post_id, file_id, position, caption)
          values (${values.postId ?? postId},
                  ${values.fileId ?? (await db.newFile('post_image'))},
                  ${values.position ?? 0}, ${values.caption ?? null})
          returning id`,
    );

  const insertOption = (values: { postId?: string; position?: number; label?: string }) =>
    run(
      sql`insert into poll_options (post_id, position, label)
          values (${values.postId ?? pollPostId}, ${values.position ?? 0},
                  ${values.label ?? 'Opção'})
          returning id`,
    );

  const insertComment = (values: {
    postId?: string;
    authorUserId?: string;
    body?: string;
    deletedAt?: string | null;
    deletedBy?: string | null;
  }) =>
    run(
      sql`insert into post_comments (post_id, author_user_id, body, deleted_at, deleted_by)
          values (${values.postId ?? postId}, ${values.authorUserId ?? userId},
                  ${values.body ?? 'Comentário'}, ${values.deletedAt ?? null},
                  ${values.deletedBy ?? null})
          returning id`,
    );

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
    db = builders(connection);
    userId = await db.newUser();
    otherUserId = await db.newUser();
    athleteId = await db.newAthlete();
    groupId = await db.newGroup();
    postId = await newPost('notice');
    pollPostId = await newPost('poll');
    postImageFileId = await db.newFile('post_image');

    await insertTarget({ postId, kind: 'everyone' });
    await insertTarget({ postId, kind: 'role', role: 'coach' });
    await insertTarget({ postId, kind: 'group', groupId });
    await insertTarget({ postId, kind: 'athlete', athleteId });
    await insertImage({ postId, fileId: postImageFileId, position: 0, caption: 'Treino' });
    pollOptionId = String(
      (await insertOption({ postId: pollPostId, position: 0, label: 'Sim' }))[0]!.id,
    );
    pollOption2Id = String(
      (await insertOption({ postId: pollPostId, position: 1, label: 'Não' }))[0]!.id,
    );
    await run(
      sql`insert into poll_votes (option_id, user_id, post_id)
          values (${pollOptionId}, ${userId}, ${pollPostId})`,
    );
    await run(sql`insert into post_likes (post_id, user_id) values (${postId}, ${userId})`);
    await insertComment({ postId, body: 'Primeiro comentário' });
    await run(sql`insert into feed_reads (user_id) values (${userId})`);
  }, 120_000);
  afterAll(async () => {
    await connection.close();
    await database.stop();
  });

  describe('CHECK constraints', () => {
    const cases: [string, string, () => Promise<unknown>][] = [
      [
        'a post body longer than 5000 characters',
        'posts_body_length',
        () => insertPost({ body: 'a'.repeat(5001) }),
      ],
      [
        'a poll body longer than 5000 characters',
        'posts_body_length',
        () => insertPost({ type: 'poll', body: 'a'.repeat(5001) }),
      ],
      [
        'a notice without a body',
        'posts_body_required_unless_poll',
        () => insertPost({ type: 'notice', body: null }),
      ],
      [
        'a news post without a body',
        'posts_body_required_unless_poll',
        () => insertPost({ type: 'news', body: null }),
      ],
      [
        'an achievement without a body',
        'posts_body_required_unless_poll',
        () => insertPost({ type: 'achievement', body: null }),
      ],
      ['pinned_at without pinned_by', 'posts_pinned_pair', () => insertPost({ pinnedAt: NOW })],
      ['pinned_by without pinned_at', 'posts_pinned_pair', () => insertPost({ pinnedBy: userId })],
      [
        'deleted_at without deleted_by on posts',
        'posts_deleted_pair',
        () => insertPost({ deletedAt: NOW }),
      ],
      [
        'deleted_by without deleted_at on posts',
        'posts_deleted_pair',
        () => insertPost({ deletedBy: userId }),
      ],
      [
        'poll_multiple on a notice',
        'posts_poll_columns_only_for_polls',
        () => insertPost({ type: 'notice', pollMultiple: false }),
      ],
      [
        'poll_closes_at on a news post',
        'posts_poll_columns_only_for_polls',
        () => insertPost({ type: 'news', pollClosesAt: LATER }),
      ],
      [
        'poll_closed_at on an achievement',
        'posts_poll_columns_only_for_polls',
        () => insertPost({ type: 'achievement', pollClosedAt: NOW }),
      ],
      [
        'a poll without poll_multiple',
        'posts_poll_requires_multiple',
        () => insertPost({ type: 'poll', pollMultiple: null }),
      ],
      [
        'a public poll',
        'posts_public_not_poll',
        () => insertPost({ type: 'poll', isPublic: true }),
      ],
      [
        'an everyone target with a role',
        'post_targets_kind_matches_column',
        async () => insertTarget({ postId: await newPost(), kind: 'everyone', role: 'coach' }),
      ],
      [
        'an everyone target with a group',
        'post_targets_kind_matches_column',
        async () => insertTarget({ postId: await newPost(), kind: 'everyone', groupId }),
      ],
      [
        'an everyone target with an athlete',
        'post_targets_kind_matches_column',
        async () => insertTarget({ postId: await newPost(), kind: 'everyone', athleteId }),
      ],
      [
        'a role target without a role',
        'post_targets_kind_matches_column',
        async () => insertTarget({ postId: await newPost(), kind: 'role' }),
      ],
      [
        'a role target with a group',
        'post_targets_kind_matches_column',
        async () =>
          insertTarget({ postId: await newPost(), kind: 'role', role: 'athlete', groupId }),
      ],
      [
        'a group target without a group',
        'post_targets_kind_matches_column',
        async () => insertTarget({ postId: await newPost(), kind: 'group' }),
      ],
      [
        'a group target with an athlete',
        'post_targets_kind_matches_column',
        async () => insertTarget({ postId: await newPost(), kind: 'group', groupId, athleteId }),
      ],
      [
        'an athlete target without an athlete',
        'post_targets_kind_matches_column',
        async () => insertTarget({ postId: await newPost(), kind: 'athlete' }),
      ],
      [
        'an athlete target with a role',
        'post_targets_kind_matches_column',
        async () =>
          insertTarget({ postId: await newPost(), kind: 'athlete', athleteId, role: 'guardian' }),
      ],
      [
        'a negative image position',
        'post_images_position_non_negative',
        async () => insertImage({ postId: await newPost(), position: -1 }),
      ],
      [
        'a negative poll option position',
        'poll_options_position_non_negative',
        async () => insertOption({ postId: await newPost('poll'), position: -1 }),
      ],
      [
        'a comment body longer than 2000 characters',
        'post_comments_body_length',
        () => insertComment({ body: 'c'.repeat(2001) }),
      ],
      [
        'deleted_at without deleted_by on post_comments',
        'post_comments_deleted_pair',
        () => insertComment({ deletedAt: NOW }),
      ],
      [
        'deleted_by without deleted_at on post_comments',
        'post_comments_deleted_pair',
        () => insertComment({ deletedBy: userId }),
      ],
    ];

    it.each(cases)('rejects %s (%s)', async (_label, constraint, statement) => {
      expect(await violation(statement())).toEqual({ code: '23514', constraint });
    });

    it.each([
      [
        'a public pinned notice with a 5000-character body',
        () =>
          insertPost({
            type: 'notice',
            body: 'a'.repeat(5000),
            isPublic: true,
            pinnedAt: NOW,
            pinnedBy: userId,
          }),
      ],
      [
        'a soft-deleted post with both deleted columns',
        () => insertPost({ deletedAt: NOW, deletedBy: userId }),
      ],
      [
        'a poll with null body and poll_multiple = false',
        () => insertPost({ type: 'poll', body: null, pollMultiple: false }),
      ],
      [
        'a poll with body, closes_at and closed_at',
        () =>
          insertPost({
            type: 'poll',
            body: 'Escolha a data',
            pollMultiple: true,
            pollClosesAt: LATER,
            pollClosedAt: NOW,
          }),
      ],
      [
        'a post image at position 0 with a 200-character caption',
        async () => insertImage({ postId: await newPost(), position: 0, caption: 'x'.repeat(200) }),
      ],
      [
        'a poll option at position 0 with a 100-character label',
        async () =>
          insertOption({ postId: await newPost('poll'), position: 0, label: 'o'.repeat(100) }),
      ],
      [
        'a soft-deleted comment with a 2000-character body',
        () => insertComment({ body: 'c'.repeat(2000), deletedAt: NOW, deletedBy: userId }),
      ],
    ] as [string, () => Promise<unknown>][])('accepts %s', async (_label, statement) => {
      await expect(statement()).resolves.toBeDefined();
    });
  });

  describe('unique constraints, partial unique indexes and primary keys', () => {
    const cases: [string, string, () => Promise<unknown>][] = [
      [
        'a second everyone target on one post',
        'post_targets_post_everyone_unique',
        () => insertTarget({ postId, kind: 'everyone' }),
      ],
      [
        'the same role target twice on one post',
        'post_targets_post_role_unique',
        () => insertTarget({ postId, kind: 'role', role: 'coach' }),
      ],
      [
        'the same group target twice on one post',
        'post_targets_post_group_unique',
        () => insertTarget({ postId, kind: 'group', groupId }),
      ],
      [
        'the same athlete target twice on one post',
        'post_targets_post_athlete_unique',
        () => insertTarget({ postId, kind: 'athlete', athleteId }),
      ],
      [
        'one file on two post_images rows',
        'post_images_file_id_unique',
        async () => insertImage({ postId: await newPost(), fileId: postImageFileId, position: 0 }),
      ],
      [
        'the same image position twice on one post',
        'post_images_post_position_unique',
        () => insertImage({ postId, position: 0 }),
      ],
      [
        'the same poll option position twice on one post',
        'poll_options_post_position_unique',
        () => insertOption({ postId: pollPostId, position: 0, label: 'Outra' }),
      ],
      [
        'a second vote for the same option and user',
        'poll_votes_option_id_user_id_pk',
        () =>
          run(
            sql`insert into poll_votes (option_id, user_id, post_id)
                values (${pollOptionId}, ${userId}, ${pollPostId})`,
          ),
      ],
      [
        'a second like for the same post and user',
        'post_likes_post_id_user_id_pk',
        () => run(sql`insert into post_likes (post_id, user_id) values (${postId}, ${userId})`),
      ],
      [
        'a second feed_reads row for the same user',
        'feed_reads_pkey',
        () => run(sql`insert into feed_reads (user_id) values (${userId})`),
      ],
    ];

    it.each(cases)('rejects %s (%s)', async (_label, constraint, statement) => {
      expect(await violation(statement())).toEqual({ code: '23505', constraint });
    });

    it('lets one user vote on multiple options of the same poll (service enforces single choice)', async () => {
      await expect(
        run(
          sql`insert into poll_votes (option_id, user_id, post_id)
              values (${pollOption2Id}, ${userId}, ${pollPostId})`,
        ),
      ).resolves.toBeDefined();
    });

    it('allows the same targets and positions on a different post', async () => {
      const otherPost = await newPost();
      await expect(insertTarget({ postId: otherPost, kind: 'everyone' })).resolves.toBeDefined();
      await expect(
        insertTarget({ postId: otherPost, kind: 'role', role: 'coach' }),
      ).resolves.toBeDefined();
      await expect(insertImage({ postId: otherPost, position: 0 })).resolves.toBeDefined();
      await expect(
        run(sql`insert into feed_reads (user_id) values (${otherUserId})`),
      ).resolves.toBeDefined();
    });
  });

  it('limits the lengths of the fixed-size varchar columns', async () => {
    expect((await violation(insertPost({ title: 't'.repeat(121) }))).code).toBe('22001');
    expect(
      (await violation(insertImage({ postId: await newPost(), caption: 'c'.repeat(201) }))).code,
    ).toBe('22001');
    expect(
      (await violation(insertOption({ postId: await newPost('poll'), label: 'l'.repeat(101) })))
        .code,
    ).toBe('22001');
  });

  const enumLabels = async (name: string) =>
    (
      await run(
        sql`select e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid
            where t.typname = ${name} order by e.enumsortorder`,
      )
    ).map((row) => row.enumlabel);

  it.each([
    ['post_type', [...POST_TYPES]],
    ['post_target_kind', [...POST_TARGET_KINDS]],
    ['post_target_role', [...POST_TARGET_ROLES]],
    [
      'file_kind',
      [
        'enrollment_document',
        'athlete_document',
        'athlete_photo',
        'site_image',
        'training_pdf',
        'attendance_justification',
        'event_authorization_template',
        'travel_authorization',
        'post_image',
      ],
    ],
  ])('defines %s with the agreed values', async (name, labels) => {
    expect(await enumLabels(name)).toEqual(labels);
  });

  /** `name type`, `?` when nullable, `= default` when there is one. */
  const columns = async (table: string, only?: string[]) =>
    (
      await run(
        sql`select a.attname as name, format_type(a.atttypid, a.atttypmod) as type,
                   a.attnotnull as required, pg_get_expr(d.adbin, d.adrelid) as fallback
            from pg_attribute a
            left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
            where a.attrelid = ${table}::regclass and a.attnum > 0 and not a.attisdropped
            order by a.attnum`,
      )
    )
      .filter((row) => !only || only.includes(String(row.name)))
      .map(
        (row) =>
          `${String(row.name)} ${String(row.type)}${row.required ? '' : '?'}` +
          (row.fallback ? ` = ${row.fallback as string}` : ''),
      );

  const TIMESTAMP = 'timestamp with time zone';

  it.each([
    [
      'posts',
      [
        'id uuid = gen_random_uuid()',
        'type post_type',
        'title character varying(120)',
        'body text?',
        'author_user_id uuid',
        'important boolean = false',
        `pinned_at ${TIMESTAMP}?`,
        'pinned_by uuid?',
        'is_public boolean = false',
        'comments_open boolean = true',
        'poll_multiple boolean?',
        `poll_closes_at ${TIMESTAMP}?`,
        `poll_closed_at ${TIMESTAMP}?`,
        `edited_at ${TIMESTAMP}?`,
        `deleted_at ${TIMESTAMP}?`,
        'deleted_by uuid?',
        `created_at ${TIMESTAMP} = now()`,
        `updated_at ${TIMESTAMP} = now()`,
      ],
    ],
    [
      'post_targets',
      [
        'id uuid = gen_random_uuid()',
        'post_id uuid',
        'kind post_target_kind',
        'role post_target_role?',
        'group_id uuid?',
        'athlete_id uuid?',
      ],
    ],
    [
      'post_images',
      [
        'id uuid = gen_random_uuid()',
        'post_id uuid',
        'file_id uuid',
        'position smallint',
        'caption character varying(200)?',
        'public_file_id uuid?',
      ],
    ],
    [
      'poll_options',
      [
        'id uuid = gen_random_uuid()',
        'post_id uuid',
        'position smallint',
        'label character varying(100)',
      ],
    ],
    [
      'poll_votes',
      ['option_id uuid', 'user_id uuid', 'post_id uuid', `voted_at ${TIMESTAMP} = now()`],
    ],
    ['post_likes', ['post_id uuid', 'user_id uuid', `created_at ${TIMESTAMP} = now()`]],
    [
      'post_comments',
      [
        'id uuid = gen_random_uuid()',
        'post_id uuid',
        'author_user_id uuid',
        'body text',
        `created_at ${TIMESTAMP} = now()`,
        `edited_at ${TIMESTAMP}?`,
        `deleted_at ${TIMESTAMP}?`,
        'deleted_by uuid?',
      ],
    ],
    ['feed_reads', ['user_id uuid', `seen_at ${TIMESTAMP} = now()`]],
  ])('creates %s with the agreed columns', async (table, expected) => {
    expect(await columns(table)).toEqual(expected);
  });

  it('omits per-post image authorization columns and tables (M8-D7)', async () => {
    expect(await columns('posts', ['public_confirmed_by', 'public_confirmed_at'])).toEqual([]);
    const rows = await run(
      sql`select table_name from information_schema.tables
          where table_schema = 'public' and table_name = 'post_image_athletes'`,
    );
    expect([...rows]).toEqual([]);
  });

  it.each([
    ['posts', '(pinned_at DESC NULLS LAST, created_at DESC) WHERE (deleted_at IS NULL)'],
    ['posts', '(author_user_id)'],
    ['post_targets', '(group_id)'],
    ['post_targets', '(athlete_id)'],
    ['poll_votes', '(post_id, user_id)'],
    ['post_comments', '(post_id, created_at)'],
  ])('indexes %s on %s', async (table, suffix) => {
    const rows = await run(sql`select indexdef from pg_indexes where tablename = ${table}`);

    expect(rows.some((row) => String(row.indexdef).endsWith(suffix))).toBe(true);
  });

  it('declares exactly the agreed foreign keys', async () => {
    const rows = await run(
      sql`select c.conrelid::regclass::text || '.' || a.attname || ' -> '
                   || c.confrelid::regclass::text as fk
          from pg_constraint c
          join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
          where c.contype = 'f'
            and c.conrelid::regclass::text in (${sql.join(
              S1_TABLES.map((table) => sql`${table}`),
              sql`, `,
            )})`,
    );

    expect(rows.map((row) => row.fk).sort()).toEqual([
      'feed_reads.user_id -> users',
      'poll_options.post_id -> posts',
      'poll_votes.option_id -> poll_options',
      'poll_votes.post_id -> posts',
      'poll_votes.user_id -> users',
      'post_comments.author_user_id -> users',
      'post_comments.deleted_by -> users',
      'post_comments.post_id -> posts',
      'post_images.file_id -> files',
      'post_images.post_id -> posts',
      'post_images.public_file_id -> files',
      'post_likes.post_id -> posts',
      'post_likes.user_id -> users',
      'post_targets.athlete_id -> athletes',
      'post_targets.group_id -> groups',
      'post_targets.post_id -> posts',
      'posts.author_user_id -> users',
      'posts.deleted_by -> users',
      'posts.pinned_by -> users',
    ]);
  });

  it('has no cascading foreign key anywhere in the database', async () => {
    const rows = await run(
      sql`select conname from pg_constraint
          where contype = 'f' and (confdeltype <> 'a' or confupdtype <> 'a')`,
    );

    expect([...rows]).toEqual([]);
  });

  it('refuses to delete a referenced post and rejects unknown foreign keys', async () => {
    expect((await violation(run(sql`delete from posts where id = ${postId}`))).code).toBe('23503');
    expect((await violation(insertTarget({ postId: UNKNOWN, kind: 'everyone' }))).code).toBe(
      '23503',
    );
  });
});
