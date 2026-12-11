import { INVENTORY_MAX_VARIANTS_PER_ITEM, type StoredRole } from '@escolinha/shared';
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
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const IP = '10.9.0.2';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

interface VariantBody {
  id: string;
  itemId: string;
  label: string;
  quantity: number;
  minQuantity: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  error?: { code: string; message: string };
}

interface ItemBody {
  id: string;
  categoryId: string;
  categoryName: string;
  name: string;
  description: string | null;
  loanable: boolean;
  active: boolean;
  variants: VariantBody[];
  createdAt: string;
  updatedAt: string;
  error?: { code: string; message: string };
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
let regSeq = 6000;
let activeCategoryId = '';
let secondCategoryId = '';
let inactiveCategoryId = '';

beforeEach(async () => {
  // stock_movements is append-only (protected by trigger), so never delete rows that have movements;
  // each test creates its own isolated categories/items or uses unique names.
  const suffix = ++counter;
  const [cat1] = await db()
    .insert(inventoryCategories)
    .values({ name: `Uniformes-${suffix}`, sortOrder: 100 + suffix, active: true })
    .returning();
  const [cat2] = await db()
    .insert(inventoryCategories)
    .values({ name: `Treino-${suffix}`, sortOrder: 200 + suffix, active: true })
    .returning();
  const [catOff] = await db()
    .insert(inventoryCategories)
    .values({ name: `Inativa-${suffix}`, sortOrder: 300 + suffix, active: false })
    .returning();

  activeCategoryId = cat1!.id;
  secondCategoryId = cat2!.id;
  inactiveCategoryId = catOff!.id;
});

interface Caller {
  userId: string;
  cookie: string;
}

async function caller(roles: StoredRole[]): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `inventory-${counter++}@example.org`,
    password: PASSWORD,
    roles,
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, cookie: session.token };
}

async function athleteCaller(): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `inventory-athlete-${counter++}@example.org`,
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
  return { userId: user.id, cookie: session.token };
}

async function guardianCaller(): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `inventory-guardian-${counter++}@example.org`,
    password: PASSWORD,
    roles: [],
  });
  const [childPerson] = await db()
    .insert(people)
    .values({ fullName: `Atleta Inv ${counter}`, birthDate: '2012-05-01' })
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
    relationship: 'father',
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, cookie: session.token };
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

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

async function auditOf(entityId: string) {
  return db().select().from(auditLogs).where(eq(auditLogs.entityId, entityId));
}

async function sumMovementDeltas(variantId: string): Promise<number> {
  const [row] = await db()
    .select({ total: sql<number>`coalesce(sum(${stockMovements.delta}), 0)::int` })
    .from(stockMovements)
    .where(eq(stockMovements.variantId, variantId));
  return row?.total ?? 0;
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

async function seedItemWithVariants(manager: Caller, name = `Camiseta-${counter++}`) {
  const created = await call('POST', '/api/inventory/items', manager, {
    categoryId: activeCategoryId,
    name,
    description: 'Uniforme de competição',
    loanable: true,
    variants: [
      { label: 'P', quantity: 0, minQuantity: 3 },
      { label: 'M', quantity: 0, minQuantity: 5 },
    ],
  });
  expect(created.statusCode).toBe(201);
  return created.json<ItemBody>();
}

describe('inventory API: denied access', () => {
  async function allRequests(who: Caller | null, itemId: string, variantId: string) {
    return [
      await call('GET', '/api/inventory/items', who),
      await call('POST', '/api/inventory/items', who, {
        categoryId: activeCategoryId,
        name: 'Bloqueado',
        variants: [{ label: 'Único', quantity: 2, minQuantity: 1 }],
      }),
      await call('GET', `/api/inventory/items/${itemId}`, who),
      await call('PATCH', `/api/inventory/items/${itemId}`, who, { name: 'Editado' }),
      await call('DELETE', `/api/inventory/items/${itemId}`, who),
      await call('POST', `/api/inventory/items/${itemId}/deactivate`, who),
      await call('POST', `/api/inventory/items/${itemId}/reactivate`, who),
      await call('POST', `/api/inventory/items/${itemId}/variants`, who, {
        label: 'GG',
        quantity: 1,
        minQuantity: 0,
      }),
      await call('PATCH', `/api/inventory/variants/${variantId}`, who, { label: 'G' }),
      await call('DELETE', `/api/inventory/variants/${variantId}`, who),
      await call('POST', `/api/inventory/variants/${variantId}/deactivate`, who),
      await call('POST', `/api/inventory/variants/${variantId}/reactivate`, who),
    ];
  }

  it('no session gets 401 on every inventory route and the database is unchanged', async () => {
    const manager = await caller(['management']);
    const item = await seedItemWithVariants(manager);
    const variantId = item.variants[0]!.id;
    const before = await snapshotCounts();

    const responses = await allRequests(null, item.id, variantId);
    for (const response of responses) {
      expect(response.statusCode).toBe(401);
    }
    expect(await snapshotCounts()).toEqual(before);
  });

  it.each([
    ['coach', () => caller(['coach'])],
    ['athlete', () => athleteCaller()],
    ['guardian', () => guardianCaller()],
    ['a user with no role', () => caller([])],
  ])(
    '%s gets 403 on every inventory route and the database is unchanged',
    async (_label, makeCaller) => {
      const manager = await caller(['management']);
      const item = await seedItemWithVariants(manager);
      const variantId = item.variants[0]!.id;
      const who = await makeCaller();
      const before = await snapshotCounts();

      const responses = await allRequests(who, item.id, variantId);
      for (const response of responses) {
        expect(response.statusCode).toBe(403);
        expect(response.json<ErrorBody>().error.code).toBe('forbidden');
      }
      expect(await snapshotCounts()).toEqual(before);
    },
  );
});

describe('inventory API: items CRUD, opening stock, and lifecycle', () => {
  it('creates an item with variants, writes initial_count movements for opening quantity > 0, and audits', async () => {
    const manager = await caller(['management']);

    const response = await call('POST', '/api/inventory/items', manager, {
      categoryId: activeCategoryId,
      name: '  Regata Oficial  ',
      description: '  Regata azul da fundação  ',
      loanable: true,
      variants: [
        { label: 'P', quantity: 10, minQuantity: 3 },
        { label: 'M', quantity: 0, minQuantity: 2 },
      ],
    });

    expect(response.statusCode).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    const item = response.json<ItemBody>();
    expect(item).toMatchObject({
      categoryId: activeCategoryId,
      name: 'Regata Oficial',
      description: 'Regata azul da fundação',
      loanable: true,
      active: true,
    });
    expect(item.variants).toHaveLength(2);

    const varP = item.variants.find((v) => v.label === 'P')!;
    const varM = item.variants.find((v) => v.label === 'M')!;
    expect(varP).toMatchObject({ quantity: 10, minQuantity: 3, active: true });
    expect(varM).toMatchObject({ quantity: 0, minQuantity: 2, active: true });

    // Opening quantity > 0 wrote exactly one in/initial_count movement; quantity === sum(deltas)
    const movementsP = await db()
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.variantId, varP.id));
    expect(movementsP).toHaveLength(1);
    expect(movementsP[0]).toMatchObject({
      variantId: varP.id,
      kind: 'in',
      reason: 'initial_count',
      delta: 10,
      quantityAfter: 10,
      createdBy: manager.userId,
    });
    expect(await sumMovementDeltas(varP.id)).toBe(varP.quantity);

    // Opening quantity 0 wrote no movement; quantity === sum(deltas) === 0
    const movementsM = await db()
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.variantId, varM.id));
    expect(movementsM).toHaveLength(0);
    expect(await sumMovementDeltas(varM.id)).toBe(0);

    // Audit row written
    const entries = await auditOf(item.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      action: 'inventory_item.create',
      entity: 'inventory_item',
      entityId: item.id,
      actorUserId: manager.userId,
      ip: IP,
    });
  });

  it('rejects creating an item with no variants (400), inactive category (409), or duplicate active name (409)', async () => {
    const manager = await caller(['management']);

    const noVariants = await call('POST', '/api/inventory/items', manager, {
      categoryId: activeCategoryId,
      name: 'Sem variação',
      variants: [],
    });
    expect(noVariants.statusCode).toBe(400);

    const inactiveCat = await call('POST', '/api/inventory/items', manager, {
      categoryId: inactiveCategoryId,
      name: 'Item inativo',
      variants: [{ label: 'Único' }],
    });
    expect(inactiveCat.statusCode).toBe(409);
    expect(inactiveCat.json<ErrorBody>().error.code).toBe('inactive_category');

    const first = await call('POST', '/api/inventory/items', manager, {
      categoryId: activeCategoryId,
      name: 'Cone de treino',
      variants: [{ label: 'Único' }],
    });
    expect(first.statusCode).toBe(201);

    const dup = await call('POST', '/api/inventory/items', manager, {
      categoryId: activeCategoryId,
      name: 'Cone de treino',
      variants: [{ label: 'Grande' }],
    });
    expect(dup.statusCode).toBe(409);

    // Same name in another category is allowed
    const otherCat = await call('POST', '/api/inventory/items', manager, {
      categoryId: secondCategoryId,
      name: 'Cone de treino',
      variants: [{ label: 'Único' }],
    });
    expect(otherCat.statusCode).toBe(201);
  });

  it('lists items with categoryId and active filters, and reads single item detail (200 / 404)', async () => {
    const admin = await caller(['admin']);
    const itemA = await seedItemWithVariants(admin, 'Item A');
    const itemB = await call('POST', '/api/inventory/items', admin, {
      categoryId: secondCategoryId,
      name: 'Item B',
      variants: [{ label: 'Único', quantity: 4, minQuantity: 1 }],
    });
    const itemBId = itemB.json<ItemBody>().id;
    await call('POST', `/api/inventory/items/${itemA.id}/deactivate`, admin);

    const byCatActive = await call(
      'GET',
      `/api/inventory/items?categoryId=${activeCategoryId}&active=true`,
      admin,
    );
    expect(byCatActive.statusCode).toBe(200);
    expect(byCatActive.json<ItemBody[]>()).toHaveLength(0);

    const byCatInactive = await call(
      'GET',
      `/api/inventory/items?categoryId=${activeCategoryId}&active=false`,
      admin,
    );
    expect(byCatInactive.json<ItemBody[]>().map((i) => i.id)).toEqual([itemA.id]);

    const byCatAll = await call(
      'GET',
      `/api/inventory/items?categoryId=${activeCategoryId}&active=all`,
      admin,
    );
    expect(byCatAll.json<ItemBody[]>().map((i) => i.id)).toEqual([itemA.id]);

    const detail = await call('GET', `/api/inventory/items/${itemBId}`, admin);
    expect(detail.statusCode).toBe(200);
    expect(detail.json<ItemBody>()).toMatchObject({
      id: itemBId,
      categoryId: secondCategoryId,
      name: 'Item B',
    });
    expect(detail.json<ItemBody>().variants[0]).toMatchObject({ label: 'Único', quantity: 4 });

    expect((await call('GET', `/api/inventory/items/${MISSING_ID}`, admin)).statusCode).toBe(404);
  });

  it('updates an item, enforces inactive_category and duplicate active name, and audits', async () => {
    const manager = await caller(['management']);
    const itemA = await seedItemWithVariants(manager, 'Shorts A');
    await seedItemWithVariants(manager, 'Shorts B');

    const badCat = await call('PATCH', `/api/inventory/items/${itemA.id}`, manager, {
      categoryId: inactiveCategoryId,
    });
    expect(badCat.statusCode).toBe(409);
    expect(badCat.json<ErrorBody>().error.code).toBe('inactive_category');

    const dupName = await call('PATCH', `/api/inventory/items/${itemA.id}`, manager, {
      name: 'Shorts B',
    });
    expect(dupName.statusCode).toBe(409);

    const empty = await call('PATCH', `/api/inventory/items/${itemA.id}`, manager, {});
    expect(empty.statusCode).toBe(400);

    const updated = await call('PATCH', `/api/inventory/items/${itemA.id}`, manager, {
      categoryId: secondCategoryId,
      name: 'Shorts Atualizado',
      description: null,
      loanable: false,
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json<ItemBody>()).toMatchObject({
      id: itemA.id,
      categoryId: secondCategoryId,
      name: 'Shorts Atualizado',
      description: null,
      loanable: false,
    });

    const entries = await auditOf(itemA.id);
    expect(entries.map((e) => e.action)).toContain('inventory_item.update');
  });

  it('deactivates, reactivates (blocking duplicate active name), and audits each transition once', async () => {
    const manager = await caller(['management']);
    const item = await seedItemWithVariants(manager, 'Corda');

    const off = await call('POST', `/api/inventory/items/${item.id}/deactivate`, manager);
    expect(off.statusCode).toBe(200);
    expect(off.json<ItemBody>().active).toBe(false);

    // Idempotent second deactivate
    expect(
      (await call('POST', `/api/inventory/items/${item.id}/deactivate`, manager)).statusCode,
    ).toBe(200);

    // Creating a new active item with the same name is allowed while the old one is inactive
    const replacement = await call('POST', '/api/inventory/items', manager, {
      categoryId: activeCategoryId,
      name: 'Corda',
      variants: [{ label: 'Único' }],
    });
    expect(replacement.statusCode).toBe(201);

    // Reactivating the old one now collides with the active replacement
    const collide = await call('POST', `/api/inventory/items/${item.id}/reactivate`, manager);
    expect(collide.statusCode).toBe(409);

    // Deactivate replacement, then reactivate original
    await call(
      'POST',
      `/api/inventory/items/${replacement.json<ItemBody>().id}/deactivate`,
      manager,
    );
    const on = await call('POST', `/api/inventory/items/${item.id}/reactivate`, manager);
    expect(on.statusCode).toBe(200);
    expect(on.json<ItemBody>().active).toBe(true);

    const actions = (await auditOf(item.id)).map((e) => e.action);
    expect(actions.filter((a) => a === 'inventory_item.deactivate')).toHaveLength(1);
    expect(actions.filter((a) => a === 'inventory_item.reactivate')).toHaveLength(1);
  });

  it('refuses reactivating an item whose category is inactive (409 inactive_category)', async () => {
    const manager = await caller(['management']);
    const item = await seedItemWithVariants(manager, 'Item Categoria Desativada');

    expect(
      (await call('POST', `/api/inventory/items/${item.id}/deactivate`, manager)).statusCode,
    ).toBe(200);

    // Deactivate the item's category
    await db()
      .update(inventoryCategories)
      .set({ active: false })
      .where(eq(inventoryCategories.id, activeCategoryId));

    const reactivate = await call('POST', `/api/inventory/items/${item.id}/reactivate`, manager);
    expect(reactivate.statusCode).toBe(409);
    expect(reactivate.json<ErrorBody>().error.code).toBe('inactive_category');
  });

  it('deletes an item with no movements (204 + audit) and refuses one with movements (409 has_movements)', async () => {
    const manager = await caller(['management']);
    const noMovements = await seedItemWithVariants(manager, 'Sem Movimentos');

    const deleted = await call('DELETE', `/api/inventory/items/${noMovements.id}`, manager);
    expect(deleted.statusCode).toBe(204);
    expect((await call('GET', `/api/inventory/items/${noMovements.id}`, manager)).statusCode).toBe(
      404,
    );
    expect((await auditOf(noMovements.id)).map((e) => e.action)).toContain('inventory_item.delete');

    const withOpeningStock = await call('POST', '/api/inventory/items', manager, {
      categoryId: activeCategoryId,
      name: 'Com Movimentos',
      variants: [{ label: 'Único', quantity: 5, minQuantity: 1 }],
    });
    const withMovId = withOpeningStock.json<ItemBody>().id;

    const refused = await call('DELETE', `/api/inventory/items/${withMovId}`, manager);
    expect(refused.statusCode).toBe(409);
    expect(refused.json<ErrorBody>().error.code).toBe('has_movements');
    expect((await call('GET', `/api/inventory/items/${withMovId}`, manager)).statusCode).toBe(200);
  });
});

describe('inventory API: variants CRUD, opening stock, quantity lock, and delete rules', () => {
  it('adds a variant with opening quantity (writing initial_count), edits label/minQuantity only, deactivates/reactivates, and audits', async () => {
    const manager = await caller(['management']);
    const item = await seedItemWithVariants(manager, 'Meião');

    // Add variant with opening quantity
    const added = await call('POST', `/api/inventory/items/${item.id}/variants`, manager, {
      label: 'G',
      quantity: 7,
      minQuantity: 2,
    });
    expect(added.statusCode).toBe(201);
    const variant = added.json<VariantBody>();
    expect(variant).toMatchObject({ itemId: item.id, label: 'G', quantity: 7, minQuantity: 2 });
    expect(await sumMovementDeltas(variant.id)).toBe(7);

    // Duplicate label on same item -> 409
    const dup = await call('POST', `/api/inventory/items/${item.id}/variants`, manager, {
      label: 'G',
      quantity: 0,
      minQuantity: 0,
    });
    expect(dup.statusCode).toBe(409);

    // PATCH cannot set quantity directly: only quantity -> 400; label + quantity ignores quantity
    const onlyQuantity = await call('PATCH', `/api/inventory/variants/${variant.id}`, manager, {
      quantity: 99,
    });
    expect(onlyQuantity.statusCode).toBe(400);

    const edited = await call('PATCH', `/api/inventory/variants/${variant.id}`, manager, {
      label: 'GG',
      minQuantity: 4,
      quantity: 99,
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json<VariantBody>()).toMatchObject({
      id: variant.id,
      label: 'GG',
      minQuantity: 4,
      quantity: 7,
    });

    // Deactivate and reactivate
    const off = await call('POST', `/api/inventory/variants/${variant.id}/deactivate`, manager);
    expect(off.statusCode).toBe(200);
    expect(off.json<VariantBody>().active).toBe(false);

    const on = await call('POST', `/api/inventory/variants/${variant.id}/reactivate`, manager);
    expect(on.statusCode).toBe(200);
    expect(on.json<VariantBody>().active).toBe(true);

    const actions = (await auditOf(variant.id)).map((e) => e.action).sort();
    expect(actions).toEqual([
      'inventory_variant.create',
      'inventory_variant.deactivate',
      'inventory_variant.reactivate',
      'inventory_variant.update',
    ]);
  });

  it('enforces delete rules: 204 when unused, 409 has_movements when used, 409 last_variant on the last one', async () => {
    const manager = await caller(['management']);
    const created = await call('POST', '/api/inventory/items', manager, {
      categoryId: activeCategoryId,
      name: 'Jaqueta',
      variants: [
        { label: 'P', quantity: 0, minQuantity: 0 },
        { label: 'M', quantity: 3, minQuantity: 1 },
      ],
    });
    const item = created.json<ItemBody>();
    const varP = item.variants.find((v) => v.label === 'P')!;
    const varM = item.variants.find((v) => v.label === 'M')!;

    // M has an initial_count movement -> 409 has_movements
    const delM = await call('DELETE', `/api/inventory/variants/${varM.id}`, manager);
    expect(delM.statusCode).toBe(409);
    expect(delM.json<ErrorBody>().error.code).toBe('has_movements');

    // P has no movements and item has 2 variants -> 204
    const delP = await call('DELETE', `/api/inventory/variants/${varP.id}`, manager);
    expect(delP.statusCode).toBe(204);
    expect((await auditOf(varP.id)).map((e) => e.action)).toContain('inventory_variant.delete');

    // Now M is the last variant -> 409 last_variant
    const delLast = await call('DELETE', `/api/inventory/variants/${varM.id}`, manager);
    expect(delLast.statusCode).toBe(409);
    expect(delLast.json<ErrorBody>().error.code).toBe('last_variant');
  });

  it('rejects adding a variant past INVENTORY_MAX_VARIANTS_PER_ITEM with 400', async () => {
    const manager = await caller(['management']);
    const initialVariants = Array.from({ length: INVENTORY_MAX_VARIANTS_PER_ITEM }, (_, i) => ({
      label: `T${i + 1}`,
      quantity: 0,
      minQuantity: 0,
    }));
    const created = await call('POST', '/api/inventory/items', manager, {
      categoryId: activeCategoryId,
      name: 'Item Limite Variações',
      variants: initialVariants,
    });
    expect(created.statusCode).toBe(201);
    const item = created.json<ItemBody>();
    expect(item.variants).toHaveLength(INVENTORY_MAX_VARIANTS_PER_ITEM);

    const overflow = await call('POST', `/api/inventory/items/${item.id}/variants`, manager, {
      label: 'T51',
      quantity: 0,
      minQuantity: 0,
    });
    expect(overflow.statusCode).toBe(400);
    expect(overflow.json<ErrorBody>().error.code).toBe('too_many_variants');
  });
});
