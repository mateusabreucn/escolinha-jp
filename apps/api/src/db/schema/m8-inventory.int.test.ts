import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MOVEMENT_REASONS_BY_KIND,
  STOCK_MOVEMENT_KINDS,
  STOCK_MOVEMENT_REASONS,
  type StockMovementKind,
  type StockMovementReason,
} from '@escolinha/shared';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createDb, type DbConnection } from '../client.js';
import { runMigrations } from '../migrate.js';

const drizzleFolder = fileURLToPath(new URL('../../../drizzle', import.meta.url));
/** Journal entries that existed before the M8 S2 inventory migration (0000..0011). */
const BEFORE_S2 = 12;
const UNKNOWN = '99999999-9999-4999-8999-999999999999';
const NOW = '2026-12-10T12:00:00Z';

const S2_TABLES = [
  'inventory_categories',
  'inventory_items',
  'inventory_variants',
  'stock_movements',
  'uniform_loans',
] as const;

const DEFAULT_CATEGORIES = [
  { name: 'Uniformes', sortOrder: 1, active: true },
  { name: 'Material de treino', sortOrder: 2, active: true },
  { name: 'Material de prova', sortOrder: 3, active: true },
  { name: 'Outros', sortOrder: 4, active: true },
] as const;

type Query = ReturnType<typeof sql>;

/** The driver error behind a rejected statement: SQLSTATE, constraint, and message. */
async function violation(promise: PromiseLike<unknown>): Promise<{
  code: string | undefined;
  constraint: string | undefined;
  message: string;
}> {
  try {
    await promise;
  } catch (error) {
    const cause = (
      error as { cause?: { code?: string; constraint_name?: string; message?: string } }
    ).cause;
    return {
      code: cause?.code,
      constraint: cause?.constraint_name,
      message: cause?.message ?? (error as Error).message,
    };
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

  return { run, id, newUser, newAthlete };
};

describe('M8 S2 inventory migration on an upgraded database', () => {
  let container: StartedPostgreSqlContainer;
  let connection: DbConnection;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine').start();
    const url = container.getConnectionUri();
    const workDir = await mkdtemp(join(tmpdir(), 'pre-m8-s2-migrations-'));
    await cp(drizzleFolder, workDir, { recursive: true });
    const journalPath = join(workDir, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: unknown[] };
    journal.entries = journal.entries.slice(0, BEFORE_S2);
    await writeFile(journalPath, JSON.stringify(journal));

    connection = createDb(url);
    await migrate(connection.db, { migrationsFolder: workDir });
    await rm(workDir, { recursive: true, force: true });

    await runMigrations(url);
  }, 120_000);

  afterAll(async () => {
    await connection.close();
    await container.stop();
  });

  const run = (query: Query) => connection.db.execute(query);

  it('seeds the four default categories once on an upgraded database', async () => {
    const rows = await run(
      sql`select name, sort_order as "sortOrder", active
          from inventory_categories
          order by sort_order`,
    );
    expect([...rows]).toEqual(DEFAULT_CATEGORIES);
  });

  it('leaves the remaining S2 inventory tables empty on upgrade', async () => {
    for (const table of S2_TABLES.slice(1)) {
      const rows = await run(sql`select count(*)::int as n from ${sql.identifier(table)}`);
      expect(rows[0], table).toEqual({ n: 0 });
    }
  });
});

describe('M8 S2 inventory schema', () => {
  let database: TestDatabase;
  let connection: DbConnection;
  let db: ReturnType<typeof builders>;

  let userId: string;
  let athleteId: string;
  let counter = 0;

  const run = (query: Query) => connection.db.execute(query);

  const insertCategory = (values: { name?: string; active?: boolean; sortOrder?: number } = {}) =>
    run(
      sql`insert into inventory_categories (name, active, sort_order)
          values (${values.name ?? `Categoria ${++counter}`},
                  ${values.active ?? true},
                  ${values.sortOrder ?? 10})
          returning id`,
    );
  const newCategory = async (name?: string) => String((await insertCategory({ name }))[0]!.id);

  const insertItem = async (
    values: {
      categoryId?: string;
      name?: string;
      description?: string | null;
      loanable?: boolean;
      active?: boolean;
    } = {},
  ) =>
    run(
      sql`insert into inventory_items (category_id, name, description, loanable, active)
          values (${values.categoryId ?? (await newCategory())},
                  ${values.name ?? `Item ${++counter}`},
                  ${values.description ?? null},
                  ${values.loanable ?? false},
                  ${values.active ?? true})
          returning id`,
    );
  const newItem = async (values: Parameters<typeof insertItem>[0] = {}) =>
    String((await insertItem(values))[0]!.id);

  const insertVariant = async (
    values: {
      itemId?: string;
      label?: string;
      quantity?: number;
      minQuantity?: number;
      active?: boolean;
    } = {},
  ) =>
    run(
      sql`insert into inventory_variants (item_id, label, quantity, min_quantity, active)
          values (${values.itemId ?? (await newItem())},
                  ${values.label ?? `V${++counter}`},
                  ${values.quantity ?? 0},
                  ${values.minQuantity ?? 0},
                  ${values.active ?? true})
          returning id`,
    );
  const newVariant = async (values: Parameters<typeof insertVariant>[0] = {}) =>
    String((await insertVariant(values))[0]!.id);

  const insertLoan = async (
    values: {
      athleteId?: string;
      variantId?: string;
      quantity?: number;
      returnedQuantity?: number;
      lostQuantity?: number;
      note?: string | null;
      lentBy?: string;
      lentAt?: string;
      closedAt?: string | null;
    } = {},
  ) =>
    run(
      sql`insert into uniform_loans (athlete_id, variant_id, quantity, returned_quantity,
                                     lost_quantity, note, lent_by, lent_at, closed_at)
          values (${values.athleteId ?? athleteId},
                  ${values.variantId ?? (await newVariant())},
                  ${values.quantity ?? 1},
                  ${values.returnedQuantity ?? 0},
                  ${values.lostQuantity ?? 0},
                  ${values.note ?? null},
                  ${values.lentBy ?? userId},
                  ${values.lentAt ?? NOW},
                  ${values.closedAt ?? null})
          returning id`,
    );
  const newLoan = async (values: Parameters<typeof insertLoan>[0] = {}) =>
    String((await insertLoan(values))[0]!.id);

  const insertMovement = async (
    values: {
      variantId?: string;
      kind?: StockMovementKind;
      reason?: StockMovementReason;
      delta?: number;
      quantityAfter?: number;
      note?: string | null;
      loanId?: string | null;
      createdBy?: string;
    } = {},
  ) =>
    run(
      sql`insert into stock_movements (variant_id, kind, reason, delta, quantity_after,
                                       note, loan_id, created_by)
          values (${values.variantId ?? (await newVariant())},
                  ${values.kind ?? 'in'},
                  ${values.reason ?? 'purchase'},
                  ${values.delta ?? 5},
                  ${values.quantityAfter ?? 5},
                  ${values.note ?? null},
                  ${values.loanId ?? null},
                  ${values.createdBy ?? userId})
          returning id`,
    );

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
    db = builders(connection);
    userId = await db.newUser();
    athleteId = await db.newAthlete();
  }, 120_000);

  afterAll(async () => {
    await connection.close();
    await database.stop();
  });

  describe('default category seed (M8-D22)', () => {
    it('seeds the four default categories on a fresh database', async () => {
      const rows = await run(
        sql`select name, sort_order as "sortOrder", active
            from inventory_categories
            where name in ('Uniformes', 'Material de treino', 'Material de prova', 'Outros')
            order by sort_order`,
      );
      expect([...rows]).toEqual(DEFAULT_CATEGORIES);
    });

    it('re-running the migration seed when a default name already exists does not fail or duplicate', async () => {
      const migrationSql = await readFile(join(drizzleFolder, '0012_m8_inventory.sql'), 'utf8');
      const seedStatement = migrationSql
        .split('--> statement-breakpoint')
        .map((chunk) => chunk.trim())
        .find((chunk) => /^INSERT INTO "inventory_categories"/i.test(chunk));
      expect(seedStatement).toBeDefined();

      const [existing] = await run(
        sql`select id from inventory_categories where name = 'Uniformes'`,
      );
      expect(existing).toBeDefined();

      await run(
        sql`delete from inventory_categories
            where name in ('Material de treino', 'Material de prova', 'Outros')`,
      );

      await run(sql.raw(seedStatement!));

      const rows = await run(
        sql`select id, name, sort_order as "sortOrder", active
            from inventory_categories
            where name in ('Uniformes', 'Material de treino', 'Material de prova', 'Outros')
            order by sort_order`,
      );
      expect(rows.map(({ name, sortOrder, active }) => ({ name, sortOrder, active }))).toEqual(
        DEFAULT_CATEGORIES,
      );
      expect(rows[0]!.id).toBe(existing!.id);
    });
  });

  describe('CHECK constraints', () => {
    const validDeltaForKind = (kind: StockMovementKind) => (kind === 'out' ? -1 : 1);

    const invalidKindReasonCases: [string, string, () => Promise<unknown>][] =
      STOCK_MOVEMENT_KINDS.flatMap((kind) =>
        STOCK_MOVEMENT_REASONS.filter(
          (reason) => !MOVEMENT_REASONS_BY_KIND[kind].includes(reason),
        ).map((reason): [string, string, () => Promise<unknown>] => [
          `movement pair (${kind}, ${reason})`,
          'stock_movements_kind_reason_pair',
          () =>
            insertMovement({
              kind,
              reason,
              delta: validDeltaForKind(kind),
              note: reason === 'correction' ? 'Contagem corrigida' : null,
            }),
        ]),
      );

    const cases: [string, string, () => Promise<unknown>][] = [
      [
        'negative variant quantity',
        'inventory_variants_quantity_non_negative',
        () => insertVariant({ quantity: -1 }),
      ],
      [
        'negative variant min_quantity',
        'inventory_variants_min_quantity_non_negative',
        () => insertVariant({ minQuantity: -1 }),
      ],
      [
        'in movement with delta = 0',
        'stock_movements_delta_matches_kind',
        () => insertMovement({ kind: 'in', reason: 'purchase', delta: 0 }),
      ],
      [
        'in movement with negative delta',
        'stock_movements_delta_matches_kind',
        () => insertMovement({ kind: 'in', reason: 'purchase', delta: -2 }),
      ],
      [
        'return movement with delta = 0',
        'stock_movements_delta_matches_kind',
        () => insertMovement({ kind: 'return', reason: 'loan_return', delta: 0 }),
      ],
      [
        'return movement with negative delta',
        'stock_movements_delta_matches_kind',
        () => insertMovement({ kind: 'return', reason: 'loan_return', delta: -1 }),
      ],
      [
        'out movement with delta = 0',
        'stock_movements_delta_matches_kind',
        () => insertMovement({ kind: 'out', reason: 'used', delta: 0 }),
      ],
      [
        'out movement with positive delta',
        'stock_movements_delta_matches_kind',
        () => insertMovement({ kind: 'out', reason: 'used', delta: 2 }),
      ],
      [
        'adjustment movement with delta = 0',
        'stock_movements_delta_matches_kind',
        () =>
          insertMovement({
            kind: 'adjustment',
            reason: 'correction',
            delta: 0,
            note: 'Ajuste zero',
          }),
      ],
      [
        'negative quantity_after on stock_movements',
        'stock_movements_quantity_after_non_negative',
        () => insertMovement({ quantityAfter: -1 }),
      ],
      [
        'correction movement without note',
        'stock_movements_correction_requires_note',
        () => insertMovement({ kind: 'adjustment', reason: 'correction', delta: 1, note: null }),
      ],
      [
        'correction movement with empty note',
        'stock_movements_correction_requires_note',
        () => insertMovement({ kind: 'adjustment', reason: 'correction', delta: 1, note: '' }),
      ],
      [
        'correction movement with whitespace-only note',
        'stock_movements_correction_requires_note',
        () => insertMovement({ kind: 'adjustment', reason: 'correction', delta: -1, note: '   ' }),
      ],
      ...invalidKindReasonCases,
      [
        'loan with quantity 0',
        'uniform_loans_quantity_range',
        () => insertLoan({ quantity: 0, closedAt: NOW }),
      ],
      ['loan with quantity 21', 'uniform_loans_quantity_range', () => insertLoan({ quantity: 21 })],
      [
        'loan with negative returned_quantity',
        'uniform_loans_returned_non_negative',
        () => insertLoan({ quantity: 2, returnedQuantity: -1 }),
      ],
      [
        'loan with negative lost_quantity',
        'uniform_loans_lost_non_negative',
        () => insertLoan({ quantity: 2, lostQuantity: -1 }),
      ],
      [
        'loan with returned_quantity + lost_quantity > quantity',
        'uniform_loans_counters_within_quantity',
        () => insertLoan({ quantity: 2, returnedQuantity: 2, lostQuantity: 1 }),
      ],
      [
        'loan with closed_at set before all units are accounted for',
        'uniform_loans_closed_when_settled',
        () => insertLoan({ quantity: 3, returnedQuantity: 1, lostQuantity: 1, closedAt: NOW }),
      ],
      [
        'loan with closed_at null after all units are accounted for',
        'uniform_loans_closed_when_settled',
        () => insertLoan({ quantity: 3, returnedQuantity: 2, lostQuantity: 1, closedAt: null }),
      ],
    ];

    it.each(cases)('rejects %s (%s)', async (_label, constraint, statement) => {
      const result = await violation(statement());
      expect({ code: result.code, constraint: result.constraint }).toEqual({
        code: '23514',
        constraint,
      });
    });

    it('accepts every allowed (kind, reason) movement pair and valid boundary rows', async () => {
      const variantId = await newVariant({ quantity: 0, minQuantity: 0 });
      const loanId = await newLoan({ variantId, quantity: 20 });

      for (const kind of STOCK_MOVEMENT_KINDS) {
        for (const reason of MOVEMENT_REASONS_BY_KIND[kind]) {
          await expect(
            insertMovement({
              variantId,
              kind,
              reason,
              delta: validDeltaForKind(kind),
              quantityAfter: 0,
              note: reason === 'correction' ? 'Acerto de inventário' : null,
              loanId: reason === 'delivery' || reason === 'loan_return' ? loanId : null,
            }),
          ).resolves.toBeDefined();
        }
      }

      // Negative adjustment delta is also allowed.
      await expect(
        insertMovement({
          variantId,
          kind: 'adjustment',
          reason: 'correction',
          delta: -2,
          quantityAfter: 0,
          note: 'Baixa por conferência',
        }),
      ).resolves.toBeDefined();

      // Open partial loan and closed settled loan.
      await expect(
        insertLoan({ variantId, quantity: 3, returnedQuantity: 1, lostQuantity: 1 }),
      ).resolves.toBeDefined();
      await expect(
        insertLoan({
          variantId,
          quantity: 3,
          returnedQuantity: 2,
          lostQuantity: 1,
          closedAt: NOW,
        }),
      ).resolves.toBeDefined();
    });
  });

  describe('unique constraints and partial unique indexes', () => {
    it('rejects duplicate category names (inventory_categories_name_unique)', async () => {
      const name = `CatUniq ${++counter}`;
      await insertCategory({ name });
      const result = await violation(insertCategory({ name }));
      expect({ code: result.code, constraint: result.constraint }).toEqual({
        code: '23505',
        constraint: 'inventory_categories_name_unique',
      });
    });

    it('rejects duplicate active item names in the same category (inventory_items_category_name_active_unique)', async () => {
      const categoryId = await newCategory();
      const name = `Camiseta ${++counter}`;
      await insertItem({ categoryId, name, active: true });
      const result = await violation(insertItem({ categoryId, name, active: true }));
      expect({ code: result.code, constraint: result.constraint }).toEqual({
        code: '23505',
        constraint: 'inventory_items_category_name_active_unique',
      });
    });

    it('allows duplicate item names when inactive or in different categories', async () => {
      const catA = await newCategory();
      const catB = await newCategory();
      const name = `Short ${++counter}`;
      await expect(insertItem({ categoryId: catA, name, active: true })).resolves.toBeDefined();
      await expect(insertItem({ categoryId: catA, name, active: false })).resolves.toBeDefined();
      await expect(insertItem({ categoryId: catA, name, active: false })).resolves.toBeDefined();
      await expect(insertItem({ categoryId: catB, name, active: true })).resolves.toBeDefined();
    });

    it('rejects duplicate variant labels within one item (inventory_variants_item_label_unique)', async () => {
      const itemId = await newItem();
      await insertVariant({ itemId, label: 'M' });
      const result = await violation(insertVariant({ itemId, label: 'M' }));
      expect({ code: result.code, constraint: result.constraint }).toEqual({
        code: '23505',
        constraint: 'inventory_variants_item_label_unique',
      });
    });

    it('allows the same variant label on a different item', async () => {
      const itemA = await newItem();
      const itemB = await newItem();
      await expect(insertVariant({ itemId: itemA, label: 'Único' })).resolves.toBeDefined();
      await expect(insertVariant({ itemId: itemB, label: 'Único' })).resolves.toBeDefined();
    });
  });

  describe('append-only trigger on stock_movements', () => {
    it('rejects UPDATE and leaves the movement unchanged', async () => {
      const movementId = String((await insertMovement({ note: 'original' }))[0]!.id);
      const result = await violation(
        run(sql`update stock_movements set note = 'tampered' where id = ${movementId}`),
      );
      expect(result.code).toBe('23001');
      expect(result.message).toContain('append-only');

      const [row] = await run(sql`select note from stock_movements where id = ${movementId}`);
      expect(row!.note).toBe('original');
    });

    it('rejects DELETE and keeps the movement row', async () => {
      const movementId = String((await insertMovement())[0]!.id);
      const result = await violation(
        run(sql`delete from stock_movements where id = ${movementId}`),
      );
      expect(result.code).toBe('23001');
      expect(result.message).toContain('append-only');

      const rows = await run(sql`select id from stock_movements where id = ${movementId}`);
      expect(rows).toHaveLength(1);
    });

    it('rejects TRUNCATE on stock_movements', async () => {
      const movementId = String((await insertMovement())[0]!.id);
      const result = await violation(run(sql`truncate table stock_movements`));
      expect(result.code).toBe('23001');
      expect(result.message).toContain('append-only');

      const rows = await run(sql`select id from stock_movements where id = ${movementId}`);
      expect(rows).toHaveLength(1);
    });
  });

  it('limits the lengths of the fixed-size varchar columns', async () => {
    expect((await violation(insertCategory({ name: 'c'.repeat(81) }))).code).toBe('22001');
    expect((await violation(insertItem({ name: 'n'.repeat(121) }))).code).toBe('22001');
    expect((await violation(insertItem({ description: 'd'.repeat(501) }))).code).toBe('22001');
    expect((await violation(insertVariant({ label: 'l'.repeat(41) }))).code).toBe('22001');
    expect((await violation(insertMovement({ note: 'm'.repeat(201) }))).code).toBe('22001');
    expect((await violation(insertLoan({ note: 'u'.repeat(201) }))).code).toBe('22001');
  });

  const enumLabels = async (name: string) =>
    (
      await run(
        sql`select e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid
            where t.typname = ${name} order by e.enumsortorder`,
      )
    ).map((row) => row.enumlabel);

  it.each([
    ['stock_movement_kind', [...STOCK_MOVEMENT_KINDS]],
    ['stock_movement_reason', [...STOCK_MOVEMENT_REASONS]],
  ])('defines %s with the agreed values', async (name, labels) => {
    expect(await enumLabels(name)).toEqual(labels);
  });

  /** `name type`, `?` when nullable, `= default` when there is one. */
  const columns = async (table: string) =>
    (
      await run(
        sql`select a.attname as name, format_type(a.atttypid, a.atttypmod) as type,
                   a.attnotnull as required, pg_get_expr(d.adbin, d.adrelid) as fallback
            from pg_attribute a
            left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
            where a.attrelid = ${table}::regclass and a.attnum > 0 and not a.attisdropped
            order by a.attnum`,
      )
    ).map(
      (row) =>
        `${String(row.name)} ${String(row.type)}${row.required ? '' : '?'}` +
        (row.fallback ? ` = ${row.fallback as string}` : ''),
    );

  const TIMESTAMP = 'timestamp with time zone';

  it.each([
    [
      'inventory_categories',
      [
        'id uuid = gen_random_uuid()',
        'name character varying(80)',
        'active boolean = true',
        'sort_order integer = 0',
      ],
    ],
    [
      'inventory_items',
      [
        'id uuid = gen_random_uuid()',
        'category_id uuid',
        'name character varying(120)',
        'description character varying(500)?',
        'loanable boolean = false',
        'active boolean = true',
        `created_at ${TIMESTAMP} = now()`,
        `updated_at ${TIMESTAMP} = now()`,
      ],
    ],
    [
      'inventory_variants',
      [
        'id uuid = gen_random_uuid()',
        'item_id uuid',
        'label character varying(40)',
        'quantity integer = 0',
        'min_quantity integer = 0',
        'active boolean = true',
        `created_at ${TIMESTAMP} = now()`,
        `updated_at ${TIMESTAMP} = now()`,
      ],
    ],
    [
      'stock_movements',
      [
        'id uuid = gen_random_uuid()',
        'variant_id uuid',
        'kind stock_movement_kind',
        'reason stock_movement_reason',
        'delta integer',
        'quantity_after integer',
        'note character varying(200)?',
        'loan_id uuid?',
        'created_by uuid',
        `created_at ${TIMESTAMP} = now()`,
      ],
    ],
    [
      'uniform_loans',
      [
        'id uuid = gen_random_uuid()',
        'athlete_id uuid',
        'variant_id uuid',
        'quantity integer',
        'returned_quantity integer = 0',
        'lost_quantity integer = 0',
        'note character varying(200)?',
        'lent_by uuid',
        `lent_at ${TIMESTAMP} = now()`,
        `closed_at ${TIMESTAMP}?`,
        `created_at ${TIMESTAMP} = now()`,
      ],
    ],
  ])('creates %s with the agreed columns', async (table, expected) => {
    expect(await columns(table)).toEqual(expected);
  });

  it.each([
    ['inventory_items', '(category_id, name) WHERE active'],
    ['stock_movements', '(variant_id, created_at)'],
    ['stock_movements', '(created_at)'],
    ['uniform_loans', '(athlete_id)'],
    ['uniform_loans', '(closed_at) WHERE (closed_at IS NULL)'],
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
              S2_TABLES.map((table) => sql`${table}`),
              sql`, `,
            )})`,
    );

    expect(rows.map((row) => row.fk).sort()).toEqual([
      'inventory_items.category_id -> inventory_categories',
      'inventory_variants.item_id -> inventory_items',
      'stock_movements.created_by -> users',
      'stock_movements.loan_id -> uniform_loans',
      'stock_movements.variant_id -> inventory_variants',
      'uniform_loans.athlete_id -> athletes',
      'uniform_loans.lent_by -> users',
      'uniform_loans.variant_id -> inventory_variants',
    ]);
  });

  it('has no cascading foreign key anywhere in the database', async () => {
    const rows = await run(
      sql`select conname from pg_constraint
          where contype = 'f' and (confdeltype <> 'a' or confupdtype <> 'a')`,
    );

    expect([...rows]).toEqual([]);
  });

  it('refuses to delete a referenced item and rejects unknown foreign keys', async () => {
    const itemId = await newItem();
    await newVariant({ itemId });
    expect((await violation(run(sql`delete from inventory_items where id = ${itemId}`))).code).toBe(
      '23503',
    );
    expect((await violation(insertItem({ categoryId: UNKNOWN }))).code).toBe('23503');
  });
});
