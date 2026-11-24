import { asc, count, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestDatabase, type TestDatabase } from '../../test/helpers/test-database.js';
import { createTestUser } from '../../test/helpers/test-users.js';
import { createDb, type DbConnection } from './client.js';
import { auditLogs, emailOutbox, people, userRoles, users, userTokens } from './schema/index.js';
import { runSeed } from './seed.js';

const EMAIL = 'mateus@example.org';

describe('seed: bootstrap admin (M3-D11)', () => {
  let database: TestDatabase;
  let connection: DbConnection;
  const db = () => connection.db;

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
  });

  afterAll(async () => {
    await connection.close();
    await database.stop();
  });

  // Each test starts from an empty identity: tables in foreign key order. audit_logs is
  // append-only, so the bootstrap rows are told apart by entity id instead.
  beforeEach(async () => {
    await db().delete(emailOutbox);
    await db().delete(userTokens);
    await db().delete(userRoles);
  });

  async function snapshot() {
    const [userCount] = await db().select({ n: count() }).from(users);
    const [personCount] = await db().select({ n: count() }).from(people);
    return {
      users: userCount?.n,
      people: personCount?.n,
      roles: await db().select().from(userRoles).orderBy(asc(userRoles.userId)),
      tokens: await db().select().from(userTokens).orderBy(asc(userTokens.id)),
      outbox: await db().select().from(emailOutbox).orderBy(asc(emailOutbox.id)),
      audit: await db().select().from(auditLogs).orderBy(asc(auditLogs.id)),
    };
  }

  it('does nothing when BOOTSTRAP_ADMIN_EMAIL is not set', async () => {
    const before = await snapshot();

    const result = await runSeed(database.url, {
      bootstrapAdmin: { email: null, name: 'Administrador' },
    });

    expect(result.bootstrapAdmin).toBe('not_configured');
    expect(await snapshot()).toEqual(before);
  });

  it('creates the person, an invited admin, an invite token and queues the invite', async () => {
    const result = await runSeed(database.url, {
      bootstrapAdmin: { email: EMAIL, name: 'Mateus Abreu' },
    });

    expect(result.bootstrapAdmin).toBe('invited');
    const [user] = await db().select().from(users).where(eq(users.email, EMAIL));
    expect(user).toMatchObject({ status: 'invited', passwordHash: null });
    const [person] = await db().select().from(people).where(eq(people.id, user!.personId));
    expect(person?.fullName).toBe('Mateus Abreu');
    expect(await db().select().from(userRoles).where(eq(userRoles.userId, user!.id))).toEqual([
      expect.objectContaining({ role: 'admin', grantedBy: null }),
    ]);
    const tokens = await db().select().from(userTokens).where(eq(userTokens.userId, user!.id));
    expect(tokens).toHaveLength(1);
    expect(tokens[0]?.type).toBe('invite');
    const outbox = await db().select().from(emailOutbox).where(eq(emailOutbox.toEmail, EMAIL));
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.template).toBe('invite');
    expect(Object.keys(outbox[0]?.payload as object)).toEqual(['token']);
    const audit = await db()
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entityId, user!.id))
      .orderBy(asc(auditLogs.id));
    expect(audit.map((row) => [row.action, row.actorUserId])).toEqual([
      ['user.invite', null],
      ['role.grant', null],
    ]);
  });

  it('changes nothing on a second run', async () => {
    await runSeed(database.url, { bootstrapAdmin: { email: 'segunda@example.org', name: 'X' } });
    const before = await snapshot();

    const result = await runSeed(database.url, {
      bootstrapAdmin: { email: 'segunda@example.org', name: 'X' },
    });

    expect(result.bootstrapAdmin).toBe('admin_exists');
    expect(await snapshot()).toEqual(before);
  });

  it('does nothing when another user already holds admin', async () => {
    await createTestUser(db(), {
      email: 'admin-existente@example.org',
      password: 'Senha-Senha-1',
      roles: ['admin'],
    });
    const before = await snapshot();

    const result = await runSeed(database.url, {
      bootstrapAdmin: { email: 'outra@example.org', name: 'Outra' },
    });

    expect(result.bootstrapAdmin).toBe('admin_exists');
    expect(await snapshot()).toEqual(before);
  });

  it('does not take over an existing account with that email', async () => {
    await createTestUser(db(), {
      email: 'ja-existe@example.org',
      password: 'Senha-Senha-1',
      roles: ['coach'],
    });
    const before = await snapshot();

    const result = await runSeed(database.url, {
      bootstrapAdmin: { email: 'ja-existe@example.org', name: 'Ja Existe' },
    });

    expect(result.bootstrapAdmin).toBe('email_taken');
    expect(await snapshot()).toEqual(before);
  });

  it('still seeds the foundation settings without a bootstrap admin', async () => {
    const result = await runSeed(database.url);

    expect(result.bootstrapAdmin).toBe('not_configured');
  });
});
