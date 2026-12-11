import type { StockMovementKind, StockMovementReason, StoredRole } from '@escolinha/shared';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  athletes,
  auditLogs,
  inventoryCategories,
  inventoryItems,
  inventoryVariants,
  people,
  stockMovements,
  uniformLoans,
} from '../../db/schema/index.js';
import { HttpError } from '../../http/errors.js';
import { createSession } from '../auth/auth.service.js';
import { deleteInventoryItem, deleteInventoryVariant } from './inventory.service.js';
import { createStockMovement } from './movements.service.js';
import {
  assertAllLedgersMatchQuantity,
  assertLedgerMatchesQuantity,
} from './ledger-test-helper.js';
import { recordMovement } from './record-movement.js';

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const IP = '10.9.0.14';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

interface VariantBody {
  id: string;
  itemId: string;
  label: string;
  quantity: number;
  minQuantity: number;
  active: boolean;
}

interface ItemBody {
  id: string;
  name: string;
  loanable: boolean;
  variants: VariantBody[];
}

interface MovementBody {
  id: string;
  variantId: string;
  variantLabel: string;
  itemId: string;
  itemName: string;
  kind: StockMovementKind;
  reason: StockMovementReason;
  delta: number;
  quantityAfter: number;
  note: string | null;
  loanId: string | null;
  createdBy: { userId: string; name: string };
  createdAt: string;
}

interface MovementsListBody {
  items: MovementBody[];
  nextCursor: string | null;
}

interface ErrorBody {
  error: { code: string; message: string };
}

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;

const db = () => connection.db;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

let counter = 0;
let regSeq = 7000;
let categoryId = '';

beforeEach(async () => {
  const suffix = ++counter;
  const [cat] = await db()
    .insert(inventoryCategories)
    .values({ name: `MovCat-${suffix}`, sortOrder: 100 + suffix, active: true })
    .returning();
  categoryId = cat!.id;
});

interface Caller {
  userId: string;
  personId: string;
  cookie: string;
}

async function caller(roles: StoredRole[], fullName?: string): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `movements-${counter++}@example.org`,
    password: PASSWORD,
    roles,
    ...(fullName ? { fullName } : {}),
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, personId: user.personId, cookie: session.token };
}

async function athleteCaller(): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `movements-athlete-${counter++}@example.org`,
    password: PASSWORD,
    roles: [],
  });
  await db().insert(athletes).values({
    personId: user.personId,
    registrationNumber: regSeq++,
    status: 'active',
    enrolledAt: '2026-01-10',
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, personId: user.personId, cookie: session.token };
}

async function guardianCaller(): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `movements-guardian-${counter++}@example.org`,
    password: PASSWORD,
    roles: [],
  });
  const [childPerson] = await db()
    .insert(people)
    .values({ fullName: `Atleta Mov ${counter}`, birthDate: '2012-05-01' })
    .returning();
  const [childAthlete] = await db()
    .insert(athletes)
    .values({
      personId: childPerson!.id,
      registrationNumber: regSeq++,
      status: 'active',
      enrolledAt: '2026-01-10',
    })
    .returning();
  await db().insert(athleteGuardians).values({
    athleteId: childAthlete!.id,
    guardianPersonId: user.personId,
    relationship: 'mother',
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, personId: user.personId, cookie: session.token };
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

function call(method: Method, url: string, who: Caller | null, payload?: unknown) {
  return app.inject({
    method,
    url,
    remoteAddress: IP,
    headers: {
      ...(method === 'GET' ? {} : { origin: TEST_APP_URL }),
      ...(who ? { cookie: `${COOKIE}=${who.cookie}` } : {}),
    },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

async function snapshotCounts() {
  const [items] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(inventoryItems);
  const [variants] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(inventoryVariants);
  const [movements] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(stockMovements);
  const [audits] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(auditLogs);
  return {
    items: items?.n ?? 0,
    variants: variants?.n ?? 0,
    movements: movements?.n ?? 0,
    audits: audits?.n ?? 0,
  };
}

async function seedItem(
  manager: Caller,
  opts: {
    name?: string;
    loanable?: boolean;
    variants?: Array<{ label: string; quantity?: number; minQuantity?: number }>;
  } = {},
): Promise<ItemBody> {
  const response = await call('POST', '/api/inventory/items', manager, {
    categoryId,
    name: opts.name ?? `Item-${counter++}`,
    loanable: opts.loanable ?? false,
    variants: opts.variants ?? [{ label: 'Único', quantity: 5, minQuantity: 1 }],
  });
  expect(response.statusCode).toBe(201);
  return response.json<ItemBody>();
}

describe('stock movements API: denied access', () => {
  it('no session gets 401 on movement routes and the database is unchanged', async () => {
    const manager = await caller(['management']);
    const item = await seedItem(manager);
    const variantId = item.variants[0]!.id;
    const before = await snapshotCounts();

    const postRes = await call('POST', `/api/inventory/variants/${variantId}/movements`, null, {
      kind: 'in',
      reason: 'purchase',
      quantity: 2,
    });
    const getRes = await call('GET', '/api/inventory/movements', null);

    expect(postRes.statusCode).toBe(401);
    expect(getRes.statusCode).toBe(401);
    expect(await snapshotCounts()).toEqual(before);
  });

  it.each([
    ['coach', () => caller(['coach'])],
    ['athlete', () => athleteCaller()],
    ['guardian', () => guardianCaller()],
    ['a user with no role', () => caller([])],
  ])('%s gets 403 on movement routes and the database is unchanged', async (_label, makeCaller) => {
    const manager = await caller(['management']);
    const item = await seedItem(manager);
    const variantId = item.variants[0]!.id;
    const who = await makeCaller();
    const before = await snapshotCounts();

    const postRes = await call('POST', `/api/inventory/variants/${variantId}/movements`, who, {
      kind: 'in',
      reason: 'purchase',
      quantity: 2,
    });
    const getRes = await call('GET', '/api/inventory/movements', who);

    expect(postRes.statusCode).toBe(403);
    expect(postRes.json<ErrorBody>().error.code).toBe('forbidden');
    expect(getRes.statusCode).toBe(403);
    expect(getRes.json<ErrorBody>().error.code).toBe('forbidden');
    expect(await snapshotCounts()).toEqual(before);
  });
});

describe('stock movements API: no-oversell concurrency and sum invariant', () => {
  it('two concurrent out requests for the last unit produce one 201 and one 409 insufficient_stock, quantity 0, one out movement', async () => {
    const manager = await caller(['management'], 'Gestora Concorrência');
    const item = await seedItem(manager, {
      name: 'Bola de Arremesso',
      loanable: false,
      variants: [{ label: '4kg', quantity: 1, minQuantity: 0 }],
    });
    const variantId = item.variants[0]!.id;

    const [first, second] = await Promise.all([
      call('POST', `/api/inventory/variants/${variantId}/movements`, manager, {
        kind: 'out',
        reason: 'damaged',
        quantity: 1,
        note: 'Quebrada no treino',
      }),
      call('POST', `/api/inventory/variants/${variantId}/movements`, manager, {
        kind: 'out',
        reason: 'damaged',
        quantity: 1,
        note: 'Quebrada no treino',
      }),
    ]);

    const statuses = [first.statusCode, second.statusCode].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const winner = first.statusCode === 201 ? first : second;
    const loser = first.statusCode === 409 ? first : second;

    expect(winner.json<MovementBody>()).toMatchObject({
      variantId,
      kind: 'out',
      reason: 'damaged',
      delta: -1,
      quantityAfter: 0,
    });
    expect(loser.json<ErrorBody>().error.code).toBe('insufficient_stock');

    const rows = await db()
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.variantId, variantId));
    expect(rows.filter((r) => r.kind === 'out')).toHaveLength(1);
    expect(rows).toHaveLength(2); // 1 initial_count + 1 out

    const qty = await assertLedgerMatchesQuantity(db(), variantId);
    expect(qty).toBe(0);
  });

  it('never lets quantity go below zero on sequential out or negative adjustment', async () => {
    const manager = await caller(['management']);
    const item = await seedItem(manager, {
      variants: [{ label: 'Único', quantity: 3, minQuantity: 0 }],
    });
    const variantId = item.variants[0]!.id;
    const before = await snapshotCounts();

    const overOut = await call('POST', `/api/inventory/variants/${variantId}/movements`, manager, {
      kind: 'out',
      reason: 'used',
      quantity: 4,
    });
    expect(overOut.statusCode).toBe(409);
    expect(overOut.json<ErrorBody>().error.code).toBe('insufficient_stock');

    const overAdj = await call('POST', `/api/inventory/variants/${variantId}/movements`, manager, {
      kind: 'adjustment',
      reason: 'correction',
      quantity: -4,
      note: 'Erro de contagem',
    });
    expect(overAdj.statusCode).toBe(409);
    expect(overAdj.json<ErrorBody>().error.code).toBe('insufficient_stock');

    expect(await snapshotCounts()).toEqual(before);
    expect(await assertLedgerMatchesQuantity(db(), variantId)).toBe(3);
  });

  it('keeps sum(delta) === quantity across a mixed flow, writes no audit rows, and exposes no edit/delete routes', async () => {
    const admin = await caller(['admin'], 'Maria Gestora');
    const item = await seedItem(admin, {
      name: 'Fita de Marcação',
      loanable: false,
      variants: [
        { label: 'Azul', quantity: 5, minQuantity: 2 },
        { label: 'Amarela', quantity: 0, minQuantity: 1 },
      ],
    });
    const blue = item.variants.find((v) => v.label === 'Azul')!;
    const yellow = item.variants.find((v) => v.label === 'Amarela')!;
    const auditsBefore = (await snapshotCounts()).audits;

    const m1 = await call('POST', `/api/inventory/variants/${blue.id}/movements`, admin, {
      kind: 'in',
      reason: 'purchase',
      quantity: 4,
      note: 'NF 123',
    });
    expect(m1.statusCode).toBe(201);
    expect(m1.headers['cache-control']).toBe('no-store');
    expect(m1.json<MovementBody>()).toMatchObject({
      variantId: blue.id,
      variantLabel: 'Azul',
      itemId: item.id,
      itemName: 'Fita de Marcação',
      kind: 'in',
      reason: 'purchase',
      delta: 4,
      quantityAfter: 9,
      note: 'NF 123',
      loanId: null,
      createdBy: { userId: admin.userId, name: 'Maria Gestora' },
    });

    const m2 = await call('POST', `/api/inventory/variants/${blue.id}/movements`, admin, {
      kind: 'out',
      reason: 'used',
      quantity: 3,
    });
    expect(m2.statusCode).toBe(201);
    expect(m2.json<MovementBody>()).toMatchObject({ delta: -3, quantityAfter: 6, note: null });

    const m3 = await call('POST', `/api/inventory/variants/${blue.id}/movements`, admin, {
      kind: 'adjustment',
      reason: 'correction',
      quantity: 2,
      note: 'Achados no depósito',
    });
    expect(m3.statusCode).toBe(201);
    expect(m3.json<MovementBody>()).toMatchObject({ delta: 2, quantityAfter: 8 });

    const m4 = await call('POST', `/api/inventory/variants/${blue.id}/movements`, admin, {
      kind: 'adjustment',
      reason: 'correction',
      quantity: -5,
      note: 'Recontagem mensal',
    });
    expect(m4.statusCode).toBe(201);
    expect(m4.json<MovementBody>()).toMatchObject({ delta: -5, quantityAfter: 3 });

    const m5 = await call('POST', `/api/inventory/variants/${yellow.id}/movements`, admin, {
      kind: 'in',
      reason: 'donation',
      quantity: 6,
    });
    expect(m5.statusCode).toBe(201);
    expect(m5.json<MovementBody>()).toMatchObject({ delta: 6, quantityAfter: 6 });

    await assertAllLedgersMatchQuantity(db(), [blue.id, yellow.id]);
    expect(await assertLedgerMatchesQuantity(db(), blue.id)).toBe(3);
    expect(await assertLedgerMatchesQuantity(db(), yellow.id)).toBe(6);

    // Movements are not duplicated in audit_logs (M8-D17)
    expect((await snapshotCounts()).audits).toBe(auditsBefore);

    // No route edits or deletes a movement
    const movId = m1.json<MovementBody>().id;
    expect(
      (await call('PATCH', `/api/inventory/movements/${movId}`, admin, { note: 'x' })).statusCode,
    ).toBe(404);
    expect((await call('DELETE', `/api/inventory/movements/${movId}`, admin)).statusCode).toBe(404);
  });
});

describe('stock movements API: reason, note, and variant state rules (M8-D17)', () => {
  it('refuses manual delivery and loan_return with 409 loan_route_only', async () => {
    const manager = await caller(['management']);
    const item = await seedItem(manager, {
      loanable: true,
      variants: [{ label: 'M', quantity: 5 }],
    });
    const variantId = item.variants[0]!.id;
    const before = await snapshotCounts();

    const delivery = await call('POST', `/api/inventory/variants/${variantId}/movements`, manager, {
      kind: 'out',
      reason: 'delivery',
      quantity: 1,
    });
    expect(delivery.statusCode).toBe(409);
    expect(delivery.json<ErrorBody>().error.code).toBe('loan_route_only');

    const loanReturn = await call(
      'POST',
      `/api/inventory/variants/${variantId}/movements`,
      manager,
      {
        kind: 'return',
        reason: 'loan_return',
        quantity: 1,
      },
    );
    expect(loanReturn.statusCode).toBe(409);
    expect(loanReturn.json<ErrorBody>().error.code).toBe('loan_route_only');

    expect(await snapshotCounts()).toEqual(before);
  });

  it('refuses used on a loanable item and mismatched (kind, reason) pairs with 409 reason_not_allowed', async () => {
    const manager = await caller(['management']);
    const loanableItem = await seedItem(manager, {
      loanable: true,
      variants: [{ label: 'P', quantity: 5 }],
    });
    const variantId = loanableItem.variants[0]!.id;
    const before = await snapshotCounts();

    const usedOnLoanable = await call(
      'POST',
      `/api/inventory/variants/${variantId}/movements`,
      manager,
      { kind: 'out', reason: 'used', quantity: 1 },
    );
    expect(usedOnLoanable.statusCode).toBe(409);
    expect(usedOnLoanable.json<ErrorBody>().error.code).toBe('reason_not_allowed');

    const badPairs: Array<{ kind: StockMovementKind; reason: StockMovementReason }> = [
      { kind: 'in', reason: 'used' },
      { kind: 'in', reason: 'correction' },
      { kind: 'out', reason: 'purchase' },
      { kind: 'return', reason: 'other' },
      { kind: 'adjustment', reason: 'other' },
    ];
    for (const pair of badPairs) {
      const res = await call('POST', `/api/inventory/variants/${variantId}/movements`, manager, {
        ...pair,
        quantity: 1,
        note: 'Obs',
      });
      expect(res.statusCode).toBe(409);
      expect(res.json<ErrorBody>().error.code).toBe('reason_not_allowed');
    }

    expect(await snapshotCounts()).toEqual(before);
  });

  it('requires a non-blank note for adjustment/correction (400 note_required) and rejects invalid body shapes (400)', async () => {
    const manager = await caller(['management']);
    const item = await seedItem(manager, {
      variants: [{ label: 'Único', quantity: 5 }],
    });
    const variantId = item.variants[0]!.id;
    const before = await snapshotCounts();

    const missingNote = await call(
      'POST',
      `/api/inventory/variants/${variantId}/movements`,
      manager,
      { kind: 'adjustment', reason: 'correction', quantity: 1 },
    );
    expect(missingNote.statusCode).toBe(400);
    expect(missingNote.json<ErrorBody>().error.code).toBe('note_required');

    const blankNote = await call(
      'POST',
      `/api/inventory/variants/${variantId}/movements`,
      manager,
      {
        kind: 'adjustment',
        reason: 'correction',
        quantity: 1,
        note: '   ',
      },
    );
    expect(blankNote.statusCode).toBe(400);
    expect(blankNote.json<ErrorBody>().error.code).toBe('note_required');

    const zeroQty = await call('POST', `/api/inventory/variants/${variantId}/movements`, manager, {
      kind: 'in',
      reason: 'purchase',
      quantity: 0,
    });
    expect(zeroQty.statusCode).toBe(400);

    const negIn = await call('POST', `/api/inventory/variants/${variantId}/movements`, manager, {
      kind: 'in',
      reason: 'purchase',
      quantity: -2,
    });
    expect(negIn.statusCode).toBe(400);

    expect(await snapshotCounts()).toEqual(before);
  });

  it('refuses movements on an inactive variant (409 variant_inactive) and returns 404 for unknown variant', async () => {
    const manager = await caller(['management']);
    const item = await seedItem(manager, {
      variants: [{ label: 'G', quantity: 4 }],
    });
    const variantId = item.variants[0]!.id;

    expect(
      (await call('POST', `/api/inventory/variants/${variantId}/deactivate`, manager)).statusCode,
    ).toBe(200);
    const before = await snapshotCounts();

    const res = await call('POST', `/api/inventory/variants/${variantId}/movements`, manager, {
      kind: 'in',
      reason: 'purchase',
      quantity: 2,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json<ErrorBody>().error.code).toBe('variant_inactive');

    const missing = await call('POST', `/api/inventory/variants/${MISSING_ID}/movements`, manager, {
      kind: 'in',
      reason: 'purchase',
      quantity: 2,
    });
    expect(missing.statusCode).toBe(404);

    expect(await snapshotCounts()).toEqual(before);
  });

  it('refuses a manual movement on an active variant of an inactive item (409 variant_inactive)', async () => {
    const manager = await caller(['management']);
    const item = await seedItem(manager, {
      variants: [{ label: 'M', quantity: 4 }],
    });
    const variantId = item.variants[0]!.id;

    expect(
      (await call('POST', `/api/inventory/items/${item.id}/deactivate`, manager)).statusCode,
    ).toBe(200);
    const before = await snapshotCounts();

    const res = await call('POST', `/api/inventory/variants/${variantId}/movements`, manager, {
      kind: 'in',
      reason: 'purchase',
      quantity: 2,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json<ErrorBody>().error.code).toBe('variant_inactive');

    expect(await snapshotCounts()).toEqual(before);
  });
});

describe('recordMovement service: loanId invariant (DEV-259 review)', () => {
  it('requires loanId on delivery and loan_return, and forbids loanId on all other reasons', async () => {
    const manager = await caller(['management']);
    const item = await seedItem(manager, {
      loanable: true,
      variants: [{ label: 'M', quantity: 5 }],
    });
    const variantId = item.variants[0]!.id;

    // Seed an athlete + uniform loan so we have a valid FK loanId
    const [athletePerson] = await db()
      .insert(people)
      .values({ fullName: 'Atleta Empréstimo', birthDate: '2011-03-15' })
      .returning();
    const [athlete] = await db()
      .insert(athletes)
      .values({
        personId: athletePerson!.id,
        registrationNumber: regSeq++,
        status: 'active',
        enrolledAt: '2026-01-10',
      })
      .returning();
    const [loan] = await db()
      .insert(uniformLoans)
      .values({
        athleteId: athlete!.id,
        variantId,
        quantity: 2,
        lentBy: manager.userId,
      })
      .returning();

    // delivery without loanId -> rejected
    await expect(
      db().transaction((tx) =>
        recordMovement(tx, {
          variantId,
          kind: 'out',
          reason: 'delivery',
          delta: -1,
          createdBy: manager.userId,
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 400, code: 'loan_id_required' });

    // loan_return without loanId -> rejected
    await expect(
      db().transaction((tx) =>
        recordMovement(tx, {
          variantId,
          kind: 'return',
          reason: 'loan_return',
          delta: 1,
          createdBy: manager.userId,
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 400, code: 'loan_id_required' });

    // non-loan reason with loanId -> rejected
    await expect(
      db().transaction((tx) =>
        recordMovement(tx, {
          variantId,
          kind: 'in',
          reason: 'purchase',
          delta: 1,
          loanId: loan!.id,
          createdBy: manager.userId,
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 400, code: 'loan_id_not_allowed' });

    await expect(
      db().transaction((tx) =>
        recordMovement(tx, {
          variantId,
          kind: 'out',
          reason: 'damaged',
          delta: -1,
          loanId: loan!.id,
          createdBy: manager.userId,
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 400, code: 'loan_id_not_allowed' });

    // delivery and loan_return WITH loanId -> succeed
    const delivered = await db().transaction((tx) =>
      recordMovement(tx, {
        variantId,
        kind: 'out',
        reason: 'delivery',
        delta: -2,
        loanId: loan!.id,
        createdBy: manager.userId,
      }),
    );
    expect(delivered.quantityAfter).toBe(3);
    expect(delivered.movement.loanId).toBe(loan!.id);

    const returned = await db().transaction((tx) =>
      recordMovement(tx, {
        variantId,
        kind: 'return',
        reason: 'loan_return',
        delta: 1,
        loanId: loan!.id,
        createdBy: manager.userId,
      }),
    );
    expect(returned.quantityAfter).toBe(4);
    expect(returned.movement.loanId).toBe(loan!.id);

    expect(await assertLedgerMatchesQuantity(db(), variantId)).toBe(4);
  });
});

describe('stock movements API: ledger filters and cursor pagination', () => {
  it('filters by variantId, itemId, and kind, newest first', async () => {
    const manager = await caller(['management']);
    const itemA = await seedItem(manager, {
      name: 'Item Ledger A',
      loanable: false,
      variants: [
        { label: 'P', quantity: 5 },
        { label: 'M', quantity: 0 },
      ],
    });
    const itemB = await seedItem(manager, {
      name: 'Item Ledger B',
      loanable: false,
      variants: [{ label: 'Único', quantity: 2 }],
    });

    const varAP = itemA.variants.find((v) => v.label === 'P')!;
    const varAM = itemA.variants.find((v) => v.label === 'M')!;
    const varB = itemB.variants[0]!;

    const mOut = await call('POST', `/api/inventory/variants/${varAP.id}/movements`, manager, {
      kind: 'out',
      reason: 'used',
      quantity: 2,
    });
    const mInM = await call('POST', `/api/inventory/variants/${varAM.id}/movements`, manager, {
      kind: 'in',
      reason: 'purchase',
      quantity: 3,
    });
    const mAdj = await call('POST', `/api/inventory/variants/${varB.id}/movements`, manager, {
      kind: 'adjustment',
      reason: 'correction',
      quantity: 1,
      note: 'Ajuste B',
    });

    // Filter by variantId: varAP has [mOut (newest), initial_count (oldest)]
    const byVariant = await call('GET', `/api/inventory/movements?variantId=${varAP.id}`, manager);
    expect(byVariant.statusCode).toBe(200);
    expect(byVariant.headers['cache-control']).toBe('no-store');
    const byVariantBody = byVariant.json<MovementsListBody>();
    expect(byVariantBody.nextCursor).toBeNull();
    expect(byVariantBody.items.map((m) => m.kind)).toEqual(['out', 'in']);
    expect(byVariantBody.items[0]!.id).toBe(mOut.json<MovementBody>().id);

    // Filter by itemId: itemA has [mInM, mOut, initial_count(varAP)]
    const byItem = await call('GET', `/api/inventory/movements?itemId=${itemA.id}`, manager);
    expect(byItem.statusCode).toBe(200);
    expect(byItem.json<MovementsListBody>().items.map((m) => m.id)).toContain(
      mInM.json<MovementBody>().id,
    );
    expect(byItem.json<MovementsListBody>().items).toHaveLength(3);
    expect(byItem.json<MovementsListBody>().items[0]!.id).toBe(mInM.json<MovementBody>().id);

    // Combined filter: itemId + kind
    const byItemKind = await call(
      'GET',
      `/api/inventory/movements?itemId=${itemA.id}&kind=out`,
      manager,
    );
    expect(byItemKind.statusCode).toBe(200);
    expect(byItemKind.json<MovementsListBody>().items.map((m) => m.id)).toEqual([
      mOut.json<MovementBody>().id,
    ]);

    // Filter itemB + kind=adjustment
    const byBAdj = await call(
      'GET',
      `/api/inventory/movements?itemId=${itemB.id}&kind=adjustment`,
      manager,
    );
    expect(byBAdj.statusCode).toBe(200);
    expect(byBAdj.json<MovementsListBody>().items.map((m) => m.id)).toEqual([
      mAdj.json<MovementBody>().id,
    ]);

    // Invalid cursor and invalid query params -> 400
    expect(
      (await call('GET', '/api/inventory/movements?cursor=not-valid', manager)).statusCode,
    ).toBe(400);
    expect((await call('GET', '/api/inventory/movements?variantId=bad', manager)).statusCode).toBe(
      400,
    );
    expect((await call('GET', '/api/inventory/movements?kind=invalid', manager)).statusCode).toBe(
      400,
    );
  });

  it('paginates 50 items per page with deterministic (createdAt DESC, id DESC) tie-breaking', async () => {
    const manager = await caller(['management']);
    const item = await seedItem(manager, {
      name: 'Item Paginação',
      variants: [{ label: 'Único', quantity: 0 }],
    });
    const variantId = item.variants[0]!.id;

    // Insert 55 movements directly with shared timestamps to exercise both page boundary and id tie-break
    const sharedTs = new Date('2026-12-01T12:00:00.000Z');
    const insertedIds: string[] = [];
    await db().transaction(async (tx) => {
      for (let i = 1; i <= 55; i++) {
        const [row] = await tx
          .insert(stockMovements)
          .values({
            variantId,
            kind: 'in',
            reason: 'purchase',
            delta: 1,
            quantityAfter: i,
            createdBy: manager.userId,
            // Group into 5 timestamps so the page-50 boundary falls inside a tied timestamp
            createdAt: new Date(sharedTs.getTime() + Math.floor((i - 1) / 11) * 1000),
          })
          .returning({ id: stockMovements.id });
        insertedIds.push(row!.id);
      }
      await tx
        .update(inventoryVariants)
        .set({ quantity: 55 })
        .where(eq(inventoryVariants.id, variantId));
    });

    const page1Res = await call('GET', `/api/inventory/movements?variantId=${variantId}`, manager);
    expect(page1Res.statusCode).toBe(200);
    const page1 = page1Res.json<MovementsListBody>();
    expect(page1.items).toHaveLength(50);
    expect(page1.nextCursor).not.toBeNull();

    const page2Res = await call(
      'GET',
      `/api/inventory/movements?variantId=${variantId}&cursor=${encodeURIComponent(page1.nextCursor!)}`,
      manager,
    );
    expect(page2Res.statusCode).toBe(200);
    const page2 = page2Res.json<MovementsListBody>();
    expect(page2.items).toHaveLength(5);
    expect(page2.nextCursor).toBeNull();

    const allReturnedIds = [...page1.items, ...page2.items].map((m) => m.id);
    expect(new Set(allReturnedIds).size).toBe(55);
    expect(new Set(allReturnedIds)).toEqual(new Set(insertedIds));

    // Verify monotonic descending order by (createdAt, id)
    const allItems = [...page1.items, ...page2.items];
    for (let i = 1; i < allItems.length; i++) {
      const prev = allItems[i - 1]!;
      const curr = allItems[i]!;
      const timeCmp = prev.createdAt.localeCompare(curr.createdAt);
      expect(timeCmp >= 0).toBe(true);
      if (timeCmp === 0) {
        expect(prev.id.localeCompare(curr.id) > 0).toBe(true);
      }
    }
  });
});

describe('inventory delete vs movement concurrency (PR #190 review)', () => {
  it('deleteInventoryVariant waits on a concurrent movement and rejects with 409 has_movements instead of an FK error', async () => {
    const manager = await caller(['management']);
    const item = await seedItem(manager, {
      name: 'Concorrência Delete Variante',
      variants: [
        { label: 'P', quantity: 0 },
        { label: 'M', quantity: 0 },
      ],
    });
    const varP = item.variants.find((v) => v.label === 'P')!;

    // Deterministic interleaving:
    // 1. Movement transaction locks varP via applyVariantQuantityDelta and inserts a movement, then pauses before commit.
    // 2. deleteInventoryVariant starts while the movement is uncommitted: it MUST block on varP's row lock,
    //    then see the movement once the movement commits, and throw 409 has_movements (never a PG FK 23503 error).
    let releaseMovement!: () => void;
    const movementInserted = new Promise<void>((resolve) => {
      void db().transaction(async (tx) => {
        await recordMovement(tx, {
          variantId: varP.id,
          kind: 'in',
          reason: 'purchase',
          delta: 1,
          createdBy: manager.userId,
        });
        resolve();
        await new Promise<void>((r) => {
          releaseMovement = r;
        });
      });
    });

    await movementInserted;

    const actor = {
      userId: manager.userId,
      personId: manager.personId,
      roles: ['management'] as StoredRole[],
      derived: { athleteIds: [], guardianOfAthleteIds: [], coachedAthleteIds: [] },
    };

    const deletePromise = deleteInventoryVariant(db(), actor, varP.id, { ip: IP });

    // Give deleteInventoryVariant time to reach the variant row lock before committing the movement
    await new Promise((r) => setTimeout(r, 80));
    releaseMovement();

    await expect(deletePromise).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof HttpError && err.statusCode === 409 && err.code === 'has_movements',
    );
    expect(await assertLedgerMatchesQuantity(db(), varP.id)).toBe(1);
  });

  it('deleteInventoryItem waits on a concurrent movement and rejects with 409 has_movements instead of an FK error', async () => {
    const manager = await caller(['management']);
    const item = await seedItem(manager, {
      name: 'Concorrência Delete Item',
      variants: [{ label: 'Único', quantity: 0 }],
    });
    const variantId = item.variants[0]!.id;

    let releaseMovement!: () => void;
    const movementInserted = new Promise<void>((resolve) => {
      void db().transaction(async (tx) => {
        await recordMovement(tx, {
          variantId,
          kind: 'in',
          reason: 'purchase',
          delta: 2,
          createdBy: manager.userId,
        });
        resolve();
        await new Promise<void>((r) => {
          releaseMovement = r;
        });
      });
    });

    await movementInserted;

    const actor = {
      userId: manager.userId,
      personId: manager.personId,
      roles: ['management'] as StoredRole[],
      derived: { athleteIds: [], guardianOfAthleteIds: [], coachedAthleteIds: [] },
    };

    const deletePromise = deleteInventoryItem(db(), actor, item.id, { ip: IP });

    await new Promise((r) => setTimeout(r, 80));
    releaseMovement();

    await expect(deletePromise).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof HttpError && err.statusCode === 409 && err.code === 'has_movements',
    );
    expect(await assertLedgerMatchesQuantity(db(), variantId)).toBe(2);
  });
});

describe('stock movements concurrency and timestamp order (PR #191 review)', () => {
  it('sets created_at with clock_timestamp() so concurrent movements stay in quantity_after order', async () => {
    const manager = await caller(['management']);
    const item = await seedItem(manager, {
      name: 'Ordem Timestamp',
      variants: [{ label: 'Único', quantity: 0 }],
    });
    const variantId = item.variants[0]!.id;

    // T1 begins first (earlier transaction-start now()) and waits before acquiring the row lock.
    let releaseT1!: () => void;
    let t1Started!: () => void;
    const t1Ready = new Promise<void>((resolve) => {
      t1Started = resolve;
    });

    const t1Promise = db().transaction(async (tx) => {
      // Force Postgres to assign the transaction timestamp now().
      await tx.execute(sql`select 1`);
      t1Started();
      await new Promise<void>((resolve) => {
        releaseT1 = resolve;
      });
      return recordMovement(tx, {
        variantId,
        kind: 'in',
        reason: 'purchase',
        delta: 3,
        createdBy: manager.userId,
      });
    });

    await t1Ready;
    await new Promise((r) => setTimeout(r, 40));

    // T2 starts 40ms later, acquires the row lock first, commits quantity_after = 5.
    const t2Result = await db().transaction((tx) =>
      recordMovement(tx, {
        variantId,
        kind: 'in',
        reason: 'purchase',
        delta: 5,
        createdBy: manager.userId,
      }),
    );

    // Now T1 resumes, acquires the row lock second, commits quantity_after = 8.
    releaseT1();
    const t1Result = await t1Promise;

    expect(t2Result.quantityAfter).toBe(5);
    expect(t1Result.quantityAfter).toBe(8);
    // T1 ran after T2, so its created_at must be strictly later than T2's created_at.
    expect(t1Result.movement.createdAt.getTime()).toBeGreaterThan(
      t2Result.movement.createdAt.getTime(),
    );

    const ledgerRes = await call('GET', `/api/inventory/movements?variantId=${variantId}`, manager);
    expect(ledgerRes.statusCode).toBe(200);
    expect(ledgerRes.json<MovementsListBody>().items.map((m) => m.quantityAfter)).toEqual([8, 5]);
    expect(await assertLedgerMatchesQuantity(db(), variantId)).toBe(8);
  });

  it('rejects a movement with 409 variant_inactive when racing a concurrent variant deactivation (proves FOR UPDATE)', async () => {
    const manager = await caller(['management']);
    const item = await seedItem(manager, {
      name: 'Concorrência Desativar Variante',
      variants: [{ label: 'Único', quantity: 0 }],
    });
    const variantId = item.variants[0]!.id;

    let releaseDeactivate!: () => void;
    const deactivateLocked = new Promise<void>((resolve) => {
      void db().transaction(async (tx) => {
        await tx
          .update(inventoryVariants)
          .set({ active: false, updatedAt: new Date() })
          .where(eq(inventoryVariants.id, variantId));
        resolve();
        await new Promise<void>((r) => {
          releaseDeactivate = r;
        });
      });
    });

    await deactivateLocked;

    const actor = {
      userId: manager.userId,
      personId: manager.personId,
      roles: ['management'] as StoredRole[],
      derived: { athleteIds: [], guardianOfAthleteIds: [], coachedAthleteIds: [] },
    };

    const movementPromise = createStockMovement(db(), actor, variantId, {
      kind: 'in',
      reason: 'purchase',
      quantity: 1,
    });

    // Give createStockMovement time to reach lockVariantWithItem's FOR UPDATE lock.
    await new Promise((r) => setTimeout(r, 80));
    releaseDeactivate();

    await expect(movementPromise).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof HttpError && err.statusCode === 409 && err.code === 'variant_inactive',
    );
    expect(await assertLedgerMatchesQuantity(db(), variantId)).toBe(0);
  });
});
