import type { StoredRole } from '@escolinha/shared';
import { eq } from 'drizzle-orm';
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
  people,
  stockMovements,
  uniformLoans,
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';
import {
  assertAllLedgersMatchQuantity,
  assertLedgerMatchesQuantity,
} from './ledger-test-helper.js';

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const FIXED_NOW = new Date('2026-12-10T15:00:00.000Z'); // 2026-12-10 12:00 Rio Verde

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

interface LoanBody {
  id: string;
  athleteId: string;
  athleteName: string;
  athleteInactive: boolean;
  itemId: string;
  itemName: string;
  variantId: string;
  variantLabel: string;
  quantity: number;
  returnedQuantity: number;
  lostQuantity: number;
  outstandingQuantity: number;
  note: string | null;
  lentBy: { userId: string; name: string };
  lentAt: string;
  closedAt: string | null;
  createdAt: string;
}

interface LoansListBody {
  items: LoanBody[];
  nextCursor: string | null;
}

interface AthleteLoanBody {
  id: string;
  itemName: string;
  variantLabel: string;
  quantity: number;
  returnedQuantity: number;
  lostQuantity: number;
  outstandingQuantity: number;
  note: string | null;
  lentAt: string;
  closedAt: string | null;
}

interface AthleteLoansListBody {
  items: AthleteLoanBody[];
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
  app = await buildApp({
    config: testConfig(database.url),
    db: connection.db,
    now: () => FIXED_NOW,
  });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

let counter = 0;
let regSeq = 8000;
let categoryId = '';

beforeEach(async () => {
  const suffix = ++counter;
  const [cat] = await db()
    .insert(inventoryCategories)
    .values({ name: `LoanCat-${suffix}`, sortOrder: 200 + suffix, active: true })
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
    email: `loans-${counter++}@example.org`,
    password: PASSWORD,
    roles,
    ...(fullName ? { fullName } : {}),
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return {
    userId: user.id,
    personId: user.personId,
    cookie: `${COOKIE}=${session.token}`,
  };
}

function call(method: 'GET' | 'POST', url: string, as: Caller | null, body?: unknown) {
  const headers: Record<string, string> = {};
  if (as) headers.cookie = as.cookie;
  if (method !== 'GET') headers.origin = TEST_APP_URL;
  return app.inject({
    method,
    url,
    headers,
    ...(body !== undefined ? { payload: body as Record<string, unknown> } : {}),
  });
}

async function seedItem(
  manager: Caller,
  overrides: {
    name?: string;
    loanable?: boolean;
    variants?: Array<{ label: string; quantity?: number; minQuantity?: number }>;
  } = {},
): Promise<ItemBody> {
  const res = await call('POST', '/api/inventory/items', manager, {
    categoryId,
    name: overrides.name ?? `Uniforme ${++counter}`,
    loanable: overrides.loanable ?? true,
    variants: overrides.variants ?? [{ label: 'M', quantity: 5, minQuantity: 1 }],
  });
  expect(res.statusCode).toBe(201);
  return res.json<ItemBody>();
}

async function seedAthlete(
  options: {
    fullName?: string;
    status?: 'active' | 'on_leave' | 'inactive';
    deletedPerson?: boolean;
    withLogin?: boolean;
  } = {},
): Promise<{ athleteId: string; personId: string; login?: Caller }> {
  let personId: string;
  let login: Caller | undefined;
  if (options.withLogin) {
    login = await caller([], options.fullName ?? `Atleta ${++counter}`);
    personId = login.personId;
  } else {
    const [person] = await db()
      .insert(people)
      .values({
        fullName: options.fullName ?? `Atleta ${++counter}`,
        ...(options.deletedPerson ? { deletedAt: new Date('2026-12-01T00:00:00.000Z') } : {}),
      })
      .returning();
    personId = person!.id;
  }

  const [athlete] = await db()
    .insert(athletes)
    .values({
      personId,
      registrationNumber: ++regSeq,
      status: options.status ?? 'active',
      enrolledAt: '2026-01-10',
    })
    .returning();

  return { athleteId: athlete!.id, personId, ...(login ? { login } : {}) };
}

async function linkGuardian(athleteId: string, guardianPersonId: string): Promise<void> {
  await db().insert(athleteGuardians).values({
    athleteId,
    guardianPersonId,
    relationship: 'mother',
    isPrimary: true,
  });
}

describe('uniform loans API: authentication and permissions', () => {
  it('returns 401 without session on all loan routes and GET /api/athletes/:id/loans', async () => {
    const requests = [
      call('GET', '/api/loans', null),
      call('POST', '/api/loans', null, {
        athleteId: MISSING_ID,
        variantId: MISSING_ID,
        quantity: 1,
      }),
      call('POST', `/api/loans/${MISSING_ID}/return`, null, { quantity: 1 }),
      call('POST', `/api/loans/${MISSING_ID}/lost`, null, { quantity: 1, note: 'Perdido' }),
      call('GET', `/api/athletes/${MISSING_ID}/loans`, null),
    ];
    for (const req of requests) {
      expect((await req).statusCode).toBe(401);
    }
  });

  it('returns 403 for coach, athlete, guardian and no-role on /api/loans* and leaves DB unchanged', async () => {
    const manager = await caller(['management']);
    const item = await seedItem(manager, { variants: [{ label: 'M', quantity: 5 }] });
    const variantId = item.variants[0]!.id;
    const athlete = await seedAthlete({ withLogin: true });
    const guardian = await caller([]);
    await linkGuardian(athlete.athleteId, guardian.personId);
    const coach = await caller(['coach']);
    const noRole = await caller([]);

    const createRes = await call('POST', '/api/loans', manager, {
      athleteId: athlete.athleteId,
      variantId,
      quantity: 2,
    });
    expect(createRes.statusCode).toBe(201);
    const loanId = createRes.json<LoanBody>().id;

    const loansBefore = await db()
      .select()
      .from(uniformLoans)
      .where(eq(uniformLoans.variantId, variantId));
    const movementsBefore = await db()
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.variantId, variantId));

    for (const denied of [coach, athlete.login!, guardian, noRole]) {
      expect((await call('GET', '/api/loans', denied)).statusCode).toBe(403);
      expect(
        (
          await call('POST', '/api/loans', denied, {
            athleteId: athlete.athleteId,
            variantId,
            quantity: 1,
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (await call('POST', `/api/loans/${loanId}/return`, denied, { quantity: 1 })).statusCode,
      ).toBe(403);
      expect(
        (
          await call('POST', `/api/loans/${loanId}/lost`, denied, {
            quantity: 1,
            note: 'Perdido',
          })
        ).statusCode,
      ).toBe(403);
    }

    const loansAfter = await db()
      .select()
      .from(uniformLoans)
      .where(eq(uniformLoans.variantId, variantId));
    const movementsAfter = await db()
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.variantId, variantId));
    expect(loansAfter).toHaveLength(loansBefore.length);
    expect(movementsAfter).toHaveLength(movementsBefore.length);
    expect(await assertLedgerMatchesQuantity(db(), variantId)).toBe(3);
  });

  it('enforces family scope on GET /api/athletes/:id/loans: 200 for staff, self, linked guardian; 404 for coach and other families, with no inventory leak', async () => {
    const manager = await caller(['management']);
    const admin = await caller(['admin']);
    const coach = await caller(['coach']);
    const noRole = await caller([]);

    const athleteA = await seedAthlete({ fullName: 'Atleta Família A', withLogin: true });
    const guardianA = await caller([], 'Mãe A');
    await linkGuardian(athleteA.athleteId, guardianA.personId);

    const athleteB = await seedAthlete({ fullName: 'Atleta Família B', withLogin: true });
    const guardianB = await caller([], 'Mãe B');
    await linkGuardian(athleteB.athleteId, guardianB.personId);

    const item = await seedItem(manager, {
      name: 'Camiseta Oficial',
      variants: [{ label: 'P', quantity: 10, minQuantity: 3 }],
    });
    const variantId = item.variants[0]!.id;

    const loanRes = await call('POST', '/api/loans', manager, {
      athleteId: athleteA.athleteId,
      variantId,
      quantity: 2,
      note: 'Kit campeonato',
    });
    expect(loanRes.statusCode).toBe(201);
    const loan = loanRes.json<LoanBody>();

    // Allowed callers: management, admin, athleteA (self), guardianA (linked)
    for (const allowed of [manager, admin, athleteA.login!, guardianA]) {
      const res = await call('GET', `/api/athletes/${athleteA.athleteId}/loans`, allowed);
      expect(res.statusCode).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      const body = res.json<AthleteLoansListBody>();
      expect(body.items).toHaveLength(1);
      expect(body.items[0]).toMatchObject({
        id: loan.id,
        itemName: 'Camiseta Oficial',
        variantLabel: 'P',
        quantity: 2,
        returnedQuantity: 0,
        lostQuantity: 0,
        outstandingQuantity: 2,
        note: 'Kit campeonato',
        closedAt: null,
      });
      // Must NOT leak inventory stock data or staff internals
      const raw = body.items[0] as unknown as Record<string, unknown>;
      expect(raw).not.toHaveProperty('minQuantity');
      expect(raw).not.toHaveProperty('stockQuantity');
      expect(raw).not.toHaveProperty('lentBy');
      expect(raw).not.toHaveProperty('athleteId');
    }

    // Denied callers MUST receive 404 (never 403)
    for (const denied of [coach, athleteB.login!, guardianB, noRole]) {
      const res = await call('GET', `/api/athletes/${athleteA.athleteId}/loans`, denied);
      expect(res.statusCode).toBe(404);
    }

    // Unknown athlete -> 404 even for staff
    expect((await call('GET', `/api/athletes/${MISSING_ID}/loans`, manager)).statusCode).toBe(404);
  });
});

describe('uniform loans API: create loan (POST /api/loans)', () => {
  it('writes loan, delivery movement, and loan.create audit with movementId in one transaction', async () => {
    const manager = await caller(['management'], 'Gestora Ana');
    const athlete = await seedAthlete({ fullName: 'Lucas Silva', status: 'on_leave' });
    const item = await seedItem(manager, {
      name: 'Regata Competição',
      variants: [{ label: 'G', quantity: 5 }],
    });
    const variantId = item.variants[0]!.id;

    const res = await call('POST', '/api/loans', manager, {
      athleteId: athlete.athleteId,
      variantId,
      quantity: 2,
      lentOn: '2026-12-08',
      note: 'Entrega treino terça',
    });
    expect(res.statusCode).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');

    const body = res.json<LoanBody>();
    expect(body).toMatchObject({
      athleteId: athlete.athleteId,
      athleteName: 'Lucas Silva',
      athleteInactive: false,
      itemId: item.id,
      itemName: 'Regata Competição',
      variantId,
      variantLabel: 'G',
      quantity: 2,
      returnedQuantity: 0,
      lostQuantity: 0,
      outstandingQuantity: 2,
      note: 'Entrega treino terça',
      lentBy: { userId: manager.userId, name: 'Gestora Ana' },
      closedAt: null,
    });
    // Backdated lentOn 2026-12-08 in Rio Verde (UTC-3 -> 2026-12-08T03:00:00.000Z)
    expect(body.lentAt).toBe('2026-12-08T03:00:00.000Z');

    // Ledger invariant holds: 5 - 2 = 3
    expect(await assertLedgerMatchesQuantity(db(), variantId)).toBe(3);

    // Delivery movement exists and points to this loan and variant
    const movements = await db()
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.loanId, body.id));
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      variantId,
      kind: 'out',
      reason: 'delivery',
      delta: -2,
      quantityAfter: 3,
      loanId: body.id,
      createdBy: manager.userId,
    });

    // Audit row loan.create includes movementId
    const audits = await db().select().from(auditLogs).where(eq(auditLogs.entityId, body.id));
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorUserId: manager.userId,
      action: 'loan.create',
      entity: 'uniform_loan',
      entityId: body.id,
    });
    expect(audits[0]!.changes).toMatchObject({
      movementId: { before: null, after: movements[0]!.id },
      quantity: { before: null, after: 2 },
    });
  });

  it('rolls back the loan completely when movement fails with 409 insufficient_stock', async () => {
    const manager = await caller(['management']);
    const athlete = await seedAthlete();
    const item = await seedItem(manager, {
      name: 'Short Competição',
      variants: [{ label: 'P', quantity: 1 }],
    });
    const variantId = item.variants[0]!.id;

    const res = await call('POST', '/api/loans', manager, {
      athleteId: athlete.athleteId,
      variantId,
      quantity: 2,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json<ErrorBody>().error.code).toBe('insufficient_stock');

    // Neither a loan nor a delivery movement was persisted
    const loans = await db()
      .select()
      .from(uniformLoans)
      .where(eq(uniformLoans.variantId, variantId));
    expect(loans).toHaveLength(0);

    const movements = await db()
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.variantId, variantId));
    // Only the initial_count movement exists
    expect(movements).toHaveLength(1);
    expect(movements[0]!.reason).toBe('initial_count');
    expect(await assertLedgerMatchesQuantity(db(), variantId)).toBe(1);
  });

  it('rejects inactive athlete, deleted person, inactive variant/item, non-loanable item, future lentOn, and invalid inputs', async () => {
    const manager = await caller(['management']);
    const activeAthlete = await seedAthlete({ status: 'active' });
    const inactiveAthlete = await seedAthlete({ status: 'inactive' });
    const deletedPersonAthlete = await seedAthlete({ status: 'active', deletedPerson: true });

    const loanableItem = await seedItem(manager, {
      name: 'Agasalho',
      loanable: true,
      variants: [
        { label: 'M', quantity: 4 },
        { label: 'G', quantity: 4 },
      ],
    });
    const varM = loanableItem.variants.find((v) => v.label === 'M')!;
    const varG = loanableItem.variants.find((v) => v.label === 'G')!;

    const nonLoanableItem = await seedItem(manager, {
      name: 'Cone',
      loanable: false,
      variants: [{ label: 'Único', quantity: 10 }],
    });
    const inactiveItem = await seedItem(manager, {
      name: 'Agasalho Antigo',
      loanable: true,
      variants: [{ label: 'M', quantity: 3 }],
    });

    // Deactivate varG and inactiveItem
    expect(
      (await call('POST', `/api/inventory/variants/${varG.id}/deactivate`, manager)).statusCode,
    ).toBe(200);
    expect(
      (await call('POST', `/api/inventory/items/${inactiveItem.id}/deactivate`, manager))
        .statusCode,
    ).toBe(200);

    // Inactive athlete -> 409 athlete_inactive
    const resInactive = await call('POST', '/api/loans', manager, {
      athleteId: inactiveAthlete.athleteId,
      variantId: varM.id,
      quantity: 1,
    });
    expect(resInactive.statusCode).toBe(409);
    expect(resInactive.json<ErrorBody>().error.code).toBe('athlete_inactive');

    // Soft-deleted person -> 409 athlete_inactive
    const resDeleted = await call('POST', '/api/loans', manager, {
      athleteId: deletedPersonAthlete.athleteId,
      variantId: varM.id,
      quantity: 1,
    });
    expect(resDeleted.statusCode).toBe(409);
    expect(resDeleted.json<ErrorBody>().error.code).toBe('athlete_inactive');

    // Inactive variant -> 409 variant_inactive
    const resInactiveVar = await call('POST', '/api/loans', manager, {
      athleteId: activeAthlete.athleteId,
      variantId: varG.id,
      quantity: 1,
    });
    expect(resInactiveVar.statusCode).toBe(409);
    expect(resInactiveVar.json<ErrorBody>().error.code).toBe('variant_inactive');

    // Inactive parent item -> 409 variant_inactive
    const resInactiveItem = await call('POST', '/api/loans', manager, {
      athleteId: activeAthlete.athleteId,
      variantId: inactiveItem.variants[0]!.id,
      quantity: 1,
    });
    expect(resInactiveItem.statusCode).toBe(409);
    expect(resInactiveItem.json<ErrorBody>().error.code).toBe('variant_inactive');

    // Non-loanable item -> 409 not_loanable
    const resNotLoanable = await call('POST', '/api/loans', manager, {
      athleteId: activeAthlete.athleteId,
      variantId: nonLoanableItem.variants[0]!.id,
      quantity: 1,
    });
    expect(resNotLoanable.statusCode).toBe(409);
    expect(resNotLoanable.json<ErrorBody>().error.code).toBe('not_loanable');

    // Future lentOn (FIXED_NOW is 2026-12-10 in Rio Verde) -> 400
    const resFuture = await call('POST', '/api/loans', manager, {
      athleteId: activeAthlete.athleteId,
      variantId: varM.id,
      quantity: 1,
      lentOn: '2026-12-11',
    });
    expect(resFuture.statusCode).toBe(400);

    // Invalid quantity -> 400
    expect(
      (
        await call('POST', '/api/loans', manager, {
          athleteId: activeAthlete.athleteId,
          variantId: varM.id,
          quantity: 0,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await call('POST', '/api/loans', manager, {
          athleteId: activeAthlete.athleteId,
          variantId: varM.id,
          quantity: 21,
        })
      ).statusCode,
    ).toBe(400);

    // Missing athlete / missing variant -> 404
    expect(
      (
        await call('POST', '/api/loans', manager, {
          athleteId: MISSING_ID,
          variantId: varM.id,
          quantity: 1,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await call('POST', '/api/loans', manager, {
          athleteId: activeAthlete.athleteId,
          variantId: MISSING_ID,
          quantity: 1,
        })
      ).statusCode,
    ).toBe(404);

    // Stock untouched across all failed attempts
    await assertAllLedgersMatchQuantity(db(), [
      varM.id,
      varG.id,
      nonLoanableItem.variants[0]!.id,
      inactiveItem.variants[0]!.id,
    ]);
  });
});

describe('uniform loans API: return and lost (POST /api/loans/:id/return and /lost)', () => {
  it('supports partial return, asserts delivery and loan_return share loan.variant_id, rejects over-return, and closes via lost without moving stock', async () => {
    const manager = await caller(['management']);
    const athlete = await seedAthlete();
    const item = await seedItem(manager, {
      name: 'Conjunto Uniforme',
      variants: [{ label: 'M', quantity: 6 }],
    });
    const variantId = item.variants[0]!.id;

    // Lend 3 units (stock: 6 -> 3)
    const createRes = await call('POST', '/api/loans', manager, {
      athleteId: athlete.athleteId,
      variantId,
      quantity: 3,
    });
    expect(createRes.statusCode).toBe(201);
    const loan = createRes.json<LoanBody>();
    expect(await assertLedgerMatchesQuantity(db(), variantId)).toBe(3);

    // Partial return of 1 unit (stock: 3 -> 4, loan stays open with outstanding = 2)
    const ret1 = await call('POST', `/api/loans/${loan.id}/return`, manager, { quantity: 1 });
    expect(ret1.statusCode).toBe(200);
    expect(ret1.json<LoanBody>()).toMatchObject({
      id: loan.id,
      quantity: 3,
      returnedQuantity: 1,
      lostQuantity: 0,
      outstandingQuantity: 2,
      closedAt: null,
    });
    expect(await assertLedgerMatchesQuantity(db(), variantId)).toBe(4);

    // DEV-259 review check: both delivery and loan_return movements reference loan.variantId
    const loanMovements = await db()
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.loanId, loan.id));
    expect(loanMovements).toHaveLength(2);
    const deliveryMov = loanMovements.find((m) => m.reason === 'delivery');
    const returnMov = loanMovements.find((m) => m.reason === 'loan_return');
    expect(deliveryMov).toBeDefined();
    expect(returnMov).toBeDefined();
    expect(deliveryMov!.variantId).toBe(loan.variantId);
    expect(returnMov!.variantId).toBe(loan.variantId);
    expect(returnMov!.kind).toBe('return');
    expect(returnMov!.delta).toBe(1);

    // Over-return (3 > 2 outstanding) -> 409 loan_over_return
    const overRet = await call('POST', `/api/loans/${loan.id}/return`, manager, { quantity: 3 });
    expect(overRet.statusCode).toBe(409);
    expect(overRet.json<ErrorBody>().error.code).toBe('loan_over_return');
    expect(await assertLedgerMatchesQuantity(db(), variantId)).toBe(4);

    // Lost without note -> 400
    expect(
      (await call('POST', `/api/loans/${loan.id}/lost`, manager, { quantity: 1, note: '   ' }))
        .statusCode,
    ).toBe(400);

    // Over-lost (3 > 2 outstanding) -> 409 loan_over_return
    const overLost = await call('POST', `/api/loans/${loan.id}/lost`, manager, {
      quantity: 3,
      note: 'Perdido',
    });
    expect(overLost.statusCode).toBe(409);
    expect(overLost.json<ErrorBody>().error.code).toBe('loan_over_return');

    // Mark 2 units lost -> returned (1) + lost (2) === 3 -> closes loan, moves NO stock
    const lostRes = await call('POST', `/api/loans/${loan.id}/lost`, manager, {
      quantity: 2,
      note: 'Extraviado em viagem',
    });
    expect(lostRes.statusCode).toBe(200);
    expect(lostRes.json<LoanBody>()).toMatchObject({
      id: loan.id,
      quantity: 3,
      returnedQuantity: 1,
      lostQuantity: 2,
      outstandingQuantity: 0,
      closedAt: FIXED_NOW.toISOString(),
    });

    // No stock movement added for lost; stock remains 4
    const movementsAfterLost = await db()
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.loanId, loan.id));
    expect(movementsAfterLost).toHaveLength(2);
    expect(await assertLedgerMatchesQuantity(db(), variantId)).toBe(4);

    // Closed loan rejects both return and lost with 409 loan_closed
    const closedRet = await call('POST', `/api/loans/${loan.id}/return`, manager, { quantity: 1 });
    expect(closedRet.statusCode).toBe(409);
    expect(closedRet.json<ErrorBody>().error.code).toBe('loan_closed');

    const closedLost = await call('POST', `/api/loans/${loan.id}/lost`, manager, {
      quantity: 1,
      note: 'Ainda perdido',
    });
    expect(closedLost.statusCode).toBe(409);
    expect(closedLost.json<ErrorBody>().error.code).toBe('loan_closed');

    // Audit rows: loan.create, loan.return (with movementId), loan.lost
    const audits = await db().select().from(auditLogs).where(eq(auditLogs.entityId, loan.id));
    const actions = audits.map((a) => a.action);
    expect(actions).toContain('loan.create');
    expect(actions).toContain('loan.return');
    expect(actions).toContain('loan.lost');
    const returnAudit = audits.find((a) => a.action === 'loan.return')!;
    expect(returnAudit.changes).toMatchObject({
      movementId: { before: null, after: returnMov!.id },
      returnedQuantity: { before: 0, after: 1 },
    });
    const lostAudit = audits.find((a) => a.action === 'loan.lost')!;
    expect(lostAudit.changes).toMatchObject({
      lostQuantity: { before: 0, after: 2 },
      lossNote: { before: null, after: 'Extraviado em viagem' },
    });

    // Missing loan -> 404
    expect(
      (await call('POST', `/api/loans/${MISSING_ID}/return`, manager, { quantity: 1 })).statusCode,
    ).toBe(404);
    expect(
      (
        await call('POST', `/api/loans/${MISSING_ID}/lost`, manager, {
          quantity: 1,
          note: 'Perdido',
        })
      ).statusCode,
    ).toBe(404);
  });
});

describe('uniform loans API: list, filters, ordering, pagination, and athleteInactive flag', () => {
  it('lists oldest open first, filters by status, athleteId and itemId, and flags inactive/deleted athletes', async () => {
    const manager = await caller(['management']);
    const athleteA = await seedAthlete({ fullName: 'Atleta A' });
    const athleteB = await seedAthlete({ fullName: 'Atleta B' });
    const item1 = await seedItem(manager, {
      name: 'Camiseta 1',
      variants: [{ label: 'P', quantity: 10 }],
    });
    const item2 = await seedItem(manager, {
      name: 'Short 2',
      variants: [{ label: 'P', quantity: 10 }],
    });

    // Create 3 loans with distinct lentOn dates
    const loanOldestOpen = (
      await call('POST', '/api/loans', manager, {
        athleteId: athleteA.athleteId,
        variantId: item1.variants[0]!.id,
        quantity: 1,
        lentOn: '2026-12-01',
      })
    ).json<LoanBody>();

    const loanClosed = (
      await call('POST', '/api/loans', manager, {
        athleteId: athleteA.athleteId,
        variantId: item2.variants[0]!.id,
        quantity: 1,
        lentOn: '2026-12-02',
      })
    ).json<LoanBody>();
    expect(
      (await call('POST', `/api/loans/${loanClosed.id}/return`, manager, { quantity: 1 }))
        .statusCode,
    ).toBe(200);

    const loanNewerOpen = (
      await call('POST', '/api/loans', manager, {
        athleteId: athleteB.athleteId,
        variantId: item1.variants[0]!.id,
        quantity: 1,
        lentOn: '2026-12-05',
      })
    ).json<LoanBody>();

    // Now mark athleteA inactive and soft-delete athleteB's person
    await db()
      .update(athletes)
      .set({ status: 'inactive' })
      .where(eq(athletes.id, athleteA.athleteId));
    await db().update(people).set({ deletedAt: FIXED_NOW }).where(eq(people.id, athleteB.personId));

    // Default status=open filtered by item1: oldest open first [loanOldestOpen, loanNewerOpen]
    const openByItem1 = await call('GET', `/api/loans?itemId=${item1.id}`, manager);
    expect(openByItem1.statusCode).toBe(200);
    expect(openByItem1.headers['cache-control']).toBe('no-store');
    const openItems = openByItem1.json<LoansListBody>().items;
    expect(openItems.map((l) => l.id)).toEqual([loanOldestOpen.id, loanNewerOpen.id]);
    expect(openItems[0]!.athleteInactive).toBe(true);
    expect(openItems[1]!.athleteInactive).toBe(true);

    // status=all filtered by athleteA: open first [loanOldestOpen], then closed [loanClosed]
    const allForA = await call(
      'GET',
      `/api/loans?status=all&athleteId=${athleteA.athleteId}`,
      manager,
    );
    expect(allForA.statusCode).toBe(200);
    expect(allForA.json<LoansListBody>().items.map((l) => l.id)).toEqual([
      loanOldestOpen.id,
      loanClosed.id,
    ]);

    // Invalid query params -> 400
    expect((await call('GET', '/api/loans?status=invalid', manager)).statusCode).toBe(400);
    expect((await call('GET', '/api/loans?cursor=bad-cursor', manager)).statusCode).toBe(400);
  });

  it('paginates 50 loans per page across open and closed boundary without duplicates or skips', async () => {
    const manager = await caller(['management']);
    const athlete = await seedAthlete({ fullName: 'Atleta Paginação' });
    const item = await seedItem(manager, {
      name: 'Uniforme Paginação',
      variants: [{ label: 'M', quantity: 100 }],
    });
    const variantId = item.variants[0]!.id;

    // Seed 55 loans directly (48 open + 7 closed) with shared lentAt timestamps to exercise cursor tie-break and open->closed boundary
    const insertedIds: string[] = [];
    const baseTs = new Date('2026-11-01T12:00:00.000Z');
    for (let i = 0; i < 55; i++) {
      const isClosed = i >= 48;
      const [row] = await db()
        .insert(uniformLoans)
        .values({
          athleteId: athlete.athleteId,
          variantId,
          quantity: 1,
          returnedQuantity: isClosed ? 1 : 0,
          lostQuantity: 0,
          lentBy: manager.userId,
          lentAt: new Date(baseTs.getTime() + Math.floor(i / 5) * 1000),
          closedAt: isClosed ? FIXED_NOW : null,
        })
        .returning({ id: uniformLoans.id });
      insertedIds.push(row!.id);
    }

    const page1Res = await call(
      'GET',
      `/api/loans?status=all&athleteId=${athlete.athleteId}`,
      manager,
    );
    expect(page1Res.statusCode).toBe(200);
    const page1 = page1Res.json<LoansListBody>();
    expect(page1.items).toHaveLength(50);
    expect(page1.nextCursor).not.toBeNull();
    // First 48 are open, items 48..49 are closed
    expect(page1.items.slice(0, 48).every((l) => l.closedAt === null)).toBe(true);
    expect(page1.items.slice(48).every((l) => l.closedAt !== null)).toBe(true);

    const page2Res = await call(
      'GET',
      `/api/loans?status=all&athleteId=${athlete.athleteId}&cursor=${encodeURIComponent(page1.nextCursor!)}`,
      manager,
    );
    expect(page2Res.statusCode).toBe(200);
    const page2 = page2Res.json<LoansListBody>();
    expect(page2.items).toHaveLength(5);
    expect(page2.nextCursor).toBeNull();
    expect(page2.items.every((l) => l.closedAt !== null)).toBe(true);

    const allIds = [...page1.items, ...page2.items].map((l) => l.id);
    expect(new Set(allIds).size).toBe(55);
    expect(new Set(allIds)).toEqual(new Set(insertedIds));
  });

  it('excludes closed loans from the default GET /api/loans list (status=open)', async () => {
    const manager = await caller(['management']);
    const athlete = await seedAthlete({ fullName: 'Atleta Filtro Aberto' });
    const item = await seedItem(manager, {
      name: 'Camiseta Filtro Aberto',
      variants: [{ label: 'M', quantity: 5 }],
    });
    const variantId = item.variants[0]!.id;

    const openLoan = (
      await call('POST', '/api/loans', manager, {
        athleteId: athlete.athleteId,
        variantId,
        quantity: 1,
        lentOn: '2026-12-01',
      })
    ).json<LoanBody>();

    const closedLoan = (
      await call('POST', '/api/loans', manager, {
        athleteId: athlete.athleteId,
        variantId,
        quantity: 1,
        lentOn: '2026-12-02',
      })
    ).json<LoanBody>();
    expect(
      (await call('POST', `/api/loans/${closedLoan.id}/return`, manager, { quantity: 1 }))
        .statusCode,
    ).toBe(200);

    // Default GET /api/loans (status defaults to open) must include openLoan and omit closedLoan
    const defaultForAthlete = await call(
      'GET',
      `/api/loans?athleteId=${athlete.athleteId}`,
      manager,
    );
    expect(defaultForAthlete.statusCode).toBe(200);
    expect(defaultForAthlete.json<LoansListBody>().items.map((l) => l.id)).toEqual([openLoan.id]);

    // Also verify unfiltered default list omits closedLoan
    const defaultUnfiltered = await call('GET', '/api/loans', manager);
    expect(defaultUnfiltered.statusCode).toBe(200);
    const unfilteredIds = defaultUnfiltered.json<LoansListBody>().items.map((l) => l.id);
    expect(unfilteredIds).not.toContain(closedLoan.id);
  });

  it('paginates status=all when page 1 ends on an open loan and remaining closed loans have earlier lentAt', async () => {
    const manager = await caller(['management']);
    const athlete = await seedAthlete({ fullName: 'Atleta Cursor Aberto' });
    const item = await seedItem(manager, {
      name: 'Uniforme Cursor Aberto',
      variants: [{ label: 'G', quantity: 100 }],
    });
    const variantId = item.variants[0]!.id;

    // 51 open loans with later lentAt (2026-12-05...) + 3 closed loans with earlier lentAt (2026-11-01...)
    const openIds: string[] = [];
    const closedIds: string[] = [];
    const openBase = new Date('2026-12-05T12:00:00.000Z');
    const closedBase = new Date('2026-11-01T12:00:00.000Z');

    for (let i = 0; i < 51; i++) {
      const [row] = await db()
        .insert(uniformLoans)
        .values({
          athleteId: athlete.athleteId,
          variantId,
          quantity: 1,
          returnedQuantity: 0,
          lostQuantity: 0,
          lentBy: manager.userId,
          lentAt: new Date(openBase.getTime() + i * 1000),
          closedAt: null,
        })
        .returning({ id: uniformLoans.id });
      openIds.push(row!.id);
    }

    for (let i = 0; i < 3; i++) {
      const [row] = await db()
        .insert(uniformLoans)
        .values({
          athleteId: athlete.athleteId,
          variantId,
          quantity: 1,
          returnedQuantity: 1,
          lostQuantity: 0,
          lentBy: manager.userId,
          lentAt: new Date(closedBase.getTime() + i * 1000),
          closedAt: FIXED_NOW,
        })
        .returning({ id: uniformLoans.id });
      closedIds.push(row!.id);
    }

    const page1Res = await call(
      'GET',
      `/api/loans?status=all&athleteId=${athlete.athleteId}`,
      manager,
    );
    expect(page1Res.statusCode).toBe(200);
    const page1 = page1Res.json<LoansListBody>();
    expect(page1.items).toHaveLength(50);
    expect(page1.items.every((l) => l.closedAt === null)).toBe(true);
    expect(page1.nextCursor).not.toBeNull();

    const page2Res = await call(
      'GET',
      `/api/loans?status=all&athleteId=${athlete.athleteId}&cursor=${encodeURIComponent(page1.nextCursor!)}`,
      manager,
    );
    expect(page2Res.statusCode).toBe(200);
    const page2 = page2Res.json<LoansListBody>();
    // Remaining 1 open loan + all 3 closed loans (despite earlier lentAt)
    expect(page2.items.map((l) => l.id)).toEqual([openIds[50], ...closedIds]);
    expect(page2.nextCursor).toBeNull();

    const allIds = [...page1.items, ...page2.items].map((l) => l.id);
    expect(new Set(allIds).size).toBe(54);
    expect(allIds).toEqual([...openIds, ...closedIds]);
  });
});

describe('uniform loans API: review mutation guards and deactivated-variant return', () => {
  it('serializes two concurrent full returns via FOR UPDATE on lockLoanRow (one 200, one 409 loan_closed, stock restored once)', async () => {
    const manager = await caller(['management']);
    const athlete = await seedAthlete({ fullName: 'Atleta Concorrência' });
    const item = await seedItem(manager, {
      name: 'Uniforme Concorrência',
      variants: [{ label: 'M', quantity: 5 }],
    });
    const variantId = item.variants[0]!.id;

    // Lend 2 units (stock: 5 -> 3)
    const createRes = await call('POST', '/api/loans', manager, {
      athleteId: athlete.athleteId,
      variantId,
      quantity: 2,
    });
    expect(createRes.statusCode).toBe(201);
    const loan = createRes.json<LoanBody>();
    expect(await assertLedgerMatchesQuantity(db(), variantId)).toBe(3);

    // Hold the loan row lock in a separate transaction until both concurrent returns are queued.
    let releaseHolder!: () => void;
    let holderAcquired!: () => void;
    const holderReady = new Promise<void>((resolve) => {
      holderAcquired = resolve;
    });

    const holderTx = db().transaction(async (tx) => {
      await tx
        .select({ id: uniformLoans.id })
        .from(uniformLoans)
        .where(eq(uniformLoans.id, loan.id))
        .for('update');
      holderAcquired();
      await new Promise<void>((resolve) => {
        releaseHolder = resolve;
      });
    });

    await holderReady;

    const returnA = call('POST', `/api/loans/${loan.id}/return`, manager, { quantity: 2 });
    const returnB = call('POST', `/api/loans/${loan.id}/return`, manager, { quantity: 2 });

    // Give both requests time to reach lockLoanRow before releasing the holder transaction.
    await new Promise((r) => setTimeout(r, 80));
    releaseHolder();

    const [resA, resB] = await Promise.all([returnA, returnB]);
    await holderTx;

    const statuses = [resA.statusCode, resB.statusCode].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const rejected = resA.statusCode === 409 ? resA : resB;
    expect(rejected.json<ErrorBody>().error.code).toBe('loan_closed');

    // Stock must be restored exactly once (3 + 2 = 5, never 7) and ledger invariant must hold.
    expect(await assertLedgerMatchesQuantity(db(), variantId)).toBe(5);
  });

  it('closes the loan when part is marked lost first and the remaining quantity is returned', async () => {
    const manager = await caller(['management']);
    const athlete = await seedAthlete({ fullName: 'Atleta Perda Depois Devolução' });
    const item = await seedItem(manager, {
      name: 'Uniforme Perda Primeiro',
      variants: [{ label: 'P', quantity: 5 }],
    });
    const variantId = item.variants[0]!.id;

    // Lend 3 units (stock: 5 -> 2)
    const loan = (
      await call('POST', '/api/loans', manager, {
        athleteId: athlete.athleteId,
        variantId,
        quantity: 3,
      })
    ).json<LoanBody>();

    // Mark 1 unit lost first (loan stays open, stock stays 2)
    const lostRes = await call('POST', `/api/loans/${loan.id}/lost`, manager, {
      quantity: 1,
      note: 'Camiseta rasgada',
    });
    expect(lostRes.statusCode).toBe(200);
    expect(lostRes.json<LoanBody>()).toMatchObject({
      returnedQuantity: 0,
      lostQuantity: 1,
      outstandingQuantity: 2,
      closedAt: null,
    });

    // Return the remaining 2 units -> returned (2) + lost (1) === 3 -> closedAt MUST be set
    const returnRes = await call('POST', `/api/loans/${loan.id}/return`, manager, { quantity: 2 });
    expect(returnRes.statusCode).toBe(200);
    expect(returnRes.json<LoanBody>()).toMatchObject({
      returnedQuantity: 2,
      lostQuantity: 1,
      outstandingQuantity: 0,
      closedAt: FIXED_NOW.toISOString(),
    });
    expect(await assertLedgerMatchesQuantity(db(), variantId)).toBe(4);
  });

  it('accepts a loan return even when the variant was deactivated after delivery', async () => {
    const manager = await caller(['management']);
    const athlete = await seedAthlete({ fullName: 'Atleta Variante Desativada' });
    const item = await seedItem(manager, {
      name: 'Uniforme Antigo',
      variants: [{ label: 'G', quantity: 4 }],
    });
    const variantId = item.variants[0]!.id;

    // Lend 2 units (stock: 4 -> 2)
    const loan = (
      await call('POST', '/api/loans', manager, {
        athleteId: athlete.athleteId,
        variantId,
        quantity: 2,
      })
    ).json<LoanBody>();

    // Deactivate the variant after delivery
    expect(
      (await call('POST', `/api/inventory/variants/${variantId}/deactivate`, manager)).statusCode,
    ).toBe(200);

    // Returning the existing loan must still succeed because the uniform comes back physically
    const returnRes = await call('POST', `/api/loans/${loan.id}/return`, manager, { quantity: 2 });
    expect(returnRes.statusCode).toBe(200);
    expect(returnRes.json<LoanBody>()).toMatchObject({
      id: loan.id,
      returnedQuantity: 2,
      outstandingQuantity: 0,
      closedAt: FIXED_NOW.toISOString(),
    });
    expect(await assertLedgerMatchesQuantity(db(), variantId)).toBe(4);
  });
});
