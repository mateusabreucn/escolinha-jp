import { isLowStock, lowStockDeficit, type StoredRole } from '@escolinha/shared';
import { eq, isNull, sql } from 'drizzle-orm';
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
  inventoryCategories,
  inventoryItems,
  inventoryVariants,
  people,
  uniformLoans,
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const IP = '10.9.0.16';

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
  categoryId: string;
  categoryName: string;
  name: string;
  loanable: boolean;
  active: boolean;
  variants: VariantBody[];
}

interface LowStockItemBody {
  itemId: string;
  itemName: string;
  categoryId: string;
  categoryName: string;
  loanable: boolean;
  variantId: string;
  variantLabel: string;
  quantity: number;
  minQuantity: number;
  deficit: number;
}

interface LowStockListBody {
  items: LowStockItemBody[];
  count: number;
}

interface InventorySummaryBody {
  lowStockCount: number;
  openLoansCount: number;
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
let regSeq = 8000;
let categoryId = '';
let categoryName = '';

beforeEach(async () => {
  // Isolate tests without touching append-only stock_movements: deactivate prior items and settle
  // any prior open loans so each test starts from zero low-stock variants and zero open loans.
  await db().update(inventoryItems).set({ active: false }).where(eq(inventoryItems.active, true));
  await db()
    .update(uniformLoans)
    .set({
      returnedQuantity: sql`${uniformLoans.quantity}`,
      lostQuantity: 0,
      closedAt: new Date(),
    })
    .where(isNull(uniformLoans.closedAt));

  const suffix = ++counter;
  categoryName = `LowStockCat-${suffix}`;
  const [cat] = await db()
    .insert(inventoryCategories)
    .values({ name: categoryName, sortOrder: 200 + suffix, active: true })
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
    email: `low-stock-${counter++}@example.org`,
    password: PASSWORD,
    roles,
    ...(fullName ? { fullName } : {}),
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, personId: user.personId, cookie: session.token };
}

async function athleteCaller(): Promise<{ caller: Caller; athleteId: string }> {
  const user = await createTestUser(db(), {
    email: `low-stock-athlete-${counter++}@example.org`,
    password: PASSWORD,
    roles: [],
  });
  const [athlete] = await db()
    .insert(athletes)
    .values({
      personId: user.personId,
      registrationNumber: regSeq++,
      status: 'active',
      enrolledAt: '2026-01-10',
    })
    .returning();
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return {
    caller: { userId: user.id, personId: user.personId, cookie: session.token },
    athleteId: athlete!.id,
  };
}

async function guardianCaller(): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `low-stock-guardian-${counter++}@example.org`,
    password: PASSWORD,
    roles: [],
  });
  const [childPerson] = await db()
    .insert(people)
    .values({ fullName: `Atleta LowStock ${counter}`, birthDate: '2012-05-01' })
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

async function createItem(
  staff: Caller,
  overrides: {
    name?: string;
    loanable?: boolean;
    variants: Array<{ label: string; minQuantity: number; quantity: number }>;
  },
): Promise<ItemBody> {
  const res = await call('POST', '/api/inventory/items', staff, {
    categoryId,
    name: overrides.name ?? `Item-${counter++}`,
    loanable: overrides.loanable ?? false,
    variants: overrides.variants,
  });
  expect(res.statusCode).toBe(201);
  return res.json<ItemBody>();
}

describe('GET /api/inventory/low-stock and GET /api/inventory/summary — access control', () => {
  it('returns 401 without session on both routes', async () => {
    const lowStockRes = await call('GET', '/api/inventory/low-stock', null);
    expect(lowStockRes.statusCode).toBe(401);
    expect(lowStockRes.json<ErrorBody>().error.code).toBe('unauthorized');

    const summaryRes = await call('GET', '/api/inventory/summary', null);
    expect(summaryRes.statusCode).toBe(401);
    expect(summaryRes.json<ErrorBody>().error.code).toBe('unauthorized');
  });

  it('returns 403 for coach, athlete, guardian, and no-role users on both routes', async () => {
    const coach = await caller(['coach']);
    const { caller: athlete } = await athleteCaller();
    const guardian = await guardianCaller();
    const noRole = await caller([]);

    for (const denied of [coach, athlete, guardian, noRole]) {
      const lowStockRes = await call('GET', '/api/inventory/low-stock', denied);
      expect(lowStockRes.statusCode).toBe(403);
      expect(lowStockRes.json<ErrorBody>().error.code).toBe('forbidden');

      const summaryRes = await call('GET', '/api/inventory/summary', denied);
      expect(summaryRes.statusCode).toBe(403);
      expect(summaryRes.json<ErrorBody>().error.code).toBe('forbidden');
    }
  });

  it('allows management and admin with cache-control: no-store', async () => {
    const management = await caller(['management']);
    const admin = await caller(['admin']);

    for (const staff of [management, admin]) {
      const lowStockRes = await call('GET', '/api/inventory/low-stock', staff);
      expect(lowStockRes.statusCode).toBe(200);
      expect(lowStockRes.headers['cache-control']).toBe('no-store');
      expect(lowStockRes.json<LowStockListBody>()).toEqual({ items: [], count: 0 });

      const summaryRes = await call('GET', '/api/inventory/summary', staff);
      expect(summaryRes.statusCode).toBe(200);
      expect(summaryRes.headers['cache-control']).toBe('no-store');
      expect(summaryRes.json<InventorySummaryBody>()).toEqual({
        lowStockCount: 0,
        openLoansCount: 0,
      });
    }
  });
});

describe('GET /api/inventory/low-stock — parity with shared isLowStock / lowStockDeficit', () => {
  it('matches isLowStock and lowStockDeficit across all edge cases', async () => {
    const staff = await caller(['management']);

    const activeItem = await createItem(staff, {
      name: 'Camiseta Oficial',
      loanable: true,
      variants: [
        { label: 'P', minQuantity: 5, quantity: 2 }, // below minimum -> low (deficit 3)
        { label: 'M', minQuantity: 3, quantity: 0 }, // zero with min > 0 -> low (deficit 3)
        { label: 'G', minQuantity: 5, quantity: 5 }, // equal to minimum -> NOT low
        { label: 'GG', minQuantity: 5, quantity: 7 }, // above minimum -> NOT low
        { label: 'ZeroMinZeroQty', minQuantity: 0, quantity: 0 }, // min 0 -> NOT low
        { label: 'ZeroMinPosQty', minQuantity: 0, quantity: 4 }, // min 0 -> NOT low
        { label: 'InactiveVar', minQuantity: 10, quantity: 0 }, // will be deactivated -> excluded
      ],
    });

    const inactiveVar = activeItem.variants.find((v) => v.label === 'InactiveVar')!;
    const deactVarRes = await call(
      'POST',
      `/api/inventory/variants/${inactiveVar.id}/deactivate`,
      staff,
    );
    expect(deactVarRes.statusCode).toBe(200);

    const inactiveItem = await createItem(staff, {
      name: 'Item Desativado',
      loanable: false,
      variants: [{ label: 'Unico', minQuantity: 10, quantity: 0 }],
    });
    const deactItemRes = await call(
      'POST',
      `/api/inventory/items/${inactiveItem.id}/deactivate`,
      staff,
    );
    expect(deactItemRes.statusCode).toBe(200);

    // Compute expected low-stock set using the shared rules directly.
    const allCases = [
      ...activeItem.variants.map((v) => ({
        item: activeItem,
        itemActive: true,
        variant: v,
        variantActive: v.id !== inactiveVar.id,
      })),
      ...inactiveItem.variants.map((v) => ({
        item: inactiveItem,
        itemActive: false,
        variant: v,
        variantActive: true,
      })),
    ];

    const expectedByVariantId = new Map<string, number>();
    for (const c of allCases) {
      const level = {
        active: c.itemActive && c.variantActive,
        quantity: c.variant.quantity,
        minQuantity: c.variant.minQuantity,
      };
      if (isLowStock(level)) {
        expectedByVariantId.set(c.variant.id, lowStockDeficit(level));
      }
    }
    expect(expectedByVariantId.size).toBe(2);

    const lowStockRes = await call('GET', '/api/inventory/low-stock', staff);
    expect(lowStockRes.statusCode).toBe(200);
    const body = lowStockRes.json<LowStockListBody>();

    expect(body.count).toBe(expectedByVariantId.size);
    expect(body.items).toHaveLength(expectedByVariantId.size);

    for (const entry of body.items) {
      expect(expectedByVariantId.has(entry.variantId)).toBe(true);
      expect(entry.deficit).toBe(expectedByVariantId.get(entry.variantId));
      expect(entry.itemId).toBe(activeItem.id);
      expect(entry.itemName).toBe('Camiseta Oficial');
      expect(entry.categoryId).toBe(categoryId);
      expect(entry.categoryName).toBe(categoryName);
      expect(entry.loanable).toBe(true);
    }

    const summaryRes = await call('GET', '/api/inventory/summary', staff);
    expect(summaryRes.statusCode).toBe(200);
    expect(summaryRes.json<InventorySummaryBody>()).toEqual({
      lowStockCount: body.count,
      openLoansCount: 0,
    });
  });

  it('orders by largest deficit first with deterministic tie-break (item name, variant label)', async () => {
    const staff = await caller(['management']);

    await createItem(staff, {
      name: 'Short Beta',
      loanable: true,
      variants: [
        { label: 'M', minQuantity: 6, quantity: 2 }, // deficit 4
        { label: 'G', minQuantity: 3, quantity: 2 }, // deficit 1
      ],
    });

    await createItem(staff, {
      name: 'Camisa Alfa',
      loanable: true,
      variants: [
        { label: 'P', minQuantity: 10, quantity: 1 }, // deficit 9
        { label: 'M', minQuantity: 5, quantity: 1 }, // deficit 4 (ties Short Beta M -> Camisa Alfa comes first)
        { label: 'G', minQuantity: 5, quantity: 1 }, // deficit 4 (ties Camisa Alfa M -> G comes before M)
      ],
    });

    const res = await call('GET', '/api/inventory/low-stock', staff);
    expect(res.statusCode).toBe(200);
    const body = res.json<LowStockListBody>();

    expect(body.count).toBe(5);
    expect(
      body.items.map((entry) => ({
        itemName: entry.itemName,
        variantLabel: entry.variantLabel,
        deficit: entry.deficit,
      })),
    ).toEqual([
      { itemName: 'Camisa Alfa', variantLabel: 'P', deficit: 9 },
      { itemName: 'Camisa Alfa', variantLabel: 'G', deficit: 4 },
      { itemName: 'Camisa Alfa', variantLabel: 'M', deficit: 4 },
      { itemName: 'Short Beta', variantLabel: 'M', deficit: 4 },
      { itemName: 'Short Beta', variantLabel: 'G', deficit: 1 },
    ]);
  });
});

describe('GET /api/inventory/low-stock and GET /api/inventory/summary — movement and loan updates', () => {
  it('updates low-stock list and summary counts after stock movements and uniform loans', async () => {
    const staff = await caller(['management']);
    const { athleteId } = await athleteCaller();

    const item = await createItem(staff, {
      name: 'Cone de Treino',
      loanable: false,
      variants: [{ label: 'Unico', minQuantity: 5, quantity: 5 }],
    });
    const variant = item.variants[0]!;

    const uniformItem = await createItem(staff, {
      name: 'Regata Competicao',
      loanable: true,
      variants: [{ label: 'M', minQuantity: 0, quantity: 10 }],
    });
    const uniformVariant = uniformItem.variants[0]!;

    // Initially at minimum (5 === 5) and no open loans.
    let lowRes = await call('GET', '/api/inventory/low-stock', staff);
    expect(lowRes.json<LowStockListBody>()).toEqual({ items: [], count: 0 });
    let sumRes = await call('GET', '/api/inventory/summary', staff);
    expect(sumRes.json<InventorySummaryBody>()).toEqual({
      lowStockCount: 0,
      openLoansCount: 0,
    });

    // Out movement pushes variant below minimum (5 -> 3, deficit 2).
    const outRes = await call('POST', `/api/inventory/variants/${variant.id}/movements`, staff, {
      kind: 'out',
      reason: 'used',
      quantity: 2,
    });
    expect(outRes.statusCode).toBe(201);

    lowRes = await call('GET', '/api/inventory/low-stock', staff);
    const afterOut = lowRes.json<LowStockListBody>();
    expect(afterOut.count).toBe(1);
    expect(afterOut.items[0]).toMatchObject({
      variantId: variant.id,
      quantity: 3,
      minQuantity: 5,
      deficit: 2,
    });

    sumRes = await call('GET', '/api/inventory/summary', staff);
    expect(sumRes.json<InventorySummaryBody>()).toEqual({
      lowStockCount: 1,
      openLoansCount: 0,
    });

    // Insert an open loan (closed_at IS NULL) and a closed loan in uniform_loans.
    const [openLoan] = await db()
      .insert(uniformLoans)
      .values({
        athleteId,
        variantId: uniformVariant.id,
        quantity: 2,
        returnedQuantity: 0,
        lostQuantity: 0,
        lentBy: staff.userId,
        closedAt: null,
      })
      .returning();

    await db().insert(uniformLoans).values({
      athleteId,
      variantId: uniformVariant.id,
      quantity: 1,
      returnedQuantity: 1,
      lostQuantity: 0,
      lentBy: staff.userId,
      closedAt: new Date(),
    });

    sumRes = await call('GET', '/api/inventory/summary', staff);
    expect(sumRes.json<InventorySummaryBody>()).toEqual({
      lowStockCount: 1,
      openLoansCount: 1,
    });

    // Restock movement brings variant back to minimum (3 -> 5 -> no longer low).
    const inRes = await call('POST', `/api/inventory/variants/${variant.id}/movements`, staff, {
      kind: 'in',
      reason: 'purchase',
      quantity: 2,
    });
    expect(inRes.statusCode).toBe(201);

    lowRes = await call('GET', '/api/inventory/low-stock', staff);
    expect(lowRes.json<LowStockListBody>()).toEqual({ items: [], count: 0 });

    sumRes = await call('GET', '/api/inventory/summary', staff);
    expect(sumRes.json<InventorySummaryBody>()).toEqual({
      lowStockCount: 0,
      openLoansCount: 1,
    });

    // Closing the open loan drops openLoansCount back to 0.
    await db()
      .update(uniformLoans)
      .set({ returnedQuantity: 2, closedAt: new Date() })
      .where(eq(uniformLoans.id, openLoan!.id));

    sumRes = await call('GET', '/api/inventory/summary', staff);
    expect(sumRes.json<InventorySummaryBody>()).toEqual({
      lowStockCount: 0,
      openLoansCount: 0,
    });

    // Sanity check: variant row in DB reflects final quantity.
    const [dbVariant] = await db()
      .select()
      .from(inventoryVariants)
      .where(eq(inventoryVariants.id, variant.id));
    expect(dbVariant!.quantity).toBe(5);
  });
});
