import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { auditLogs, people, users } from '../../db/schema/index.js';
import { recordAudit } from './audit.service.js';

describe('recordAudit', () => {
  let database: TestDatabase;
  let connection: DbConnection;
  let actor: { userId: string; personId: string };
  const entityId = '11111111-1111-4111-8111-111111111111';

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
    const [person] = await connection.db.insert(people).values({ fullName: 'Admin' }).returning();
    const [user] = await connection.db
      .insert(users)
      .values({ personId: person!.id, email: 'admin@example.com' })
      .returning();
    actor = { userId: user!.id, personId: person!.id };
  });
  afterAll(async () => {
    await connection.close();
    await database.stop();
  });

  const fullActor = () => ({
    ...actor,
    roles: ['admin' as const],
    derived: { athleteIds: [], guardianOfAthleteIds: [] },
  });

  const rowsFor = (action: string) =>
    connection.db.select().from(auditLogs).where(eq(auditLogs.action, action));

  it('writes the diff, actor, entity and ip in the surrounding transaction', async () => {
    await connection.db.transaction((tx) =>
      recordAudit(tx, {
        actor: fullActor(),
        action: 'person.update',
        entity: 'person',
        entityId,
        before: { fullName: 'A', cpf: '1' },
        after: { fullName: 'B', cpf: '1' },
        ip: '203.0.113.7',
      }),
    );
    const [row] = await rowsFor('person.update');
    expect(row).toMatchObject({
      actorUserId: actor.userId,
      entity: 'person',
      entityId,
      ip: '203.0.113.7',
      changes: { fullName: { before: 'A', after: 'B' } },
    });
  });

  it('accepts a null actor (system action) and a missing diff', async () => {
    await connection.db.transaction((tx) =>
      recordAudit(tx, { actor: null, action: 'user.invite', entity: 'user', entityId, ip: null }),
    );
    const [row] = await rowsFor('user.invite');
    expect(row!.actorUserId).toBeNull();
    expect(row!.ip).toBeNull();
    expect(row!.changes).toEqual({});
  });

  it('stores sensitive fields by name only', async () => {
    await connection.db.transaction((tx) =>
      recordAudit(tx, {
        actor: fullActor(),
        action: 'athlete.update',
        entity: 'athlete',
        entityId,
        before: { allergies: 'peanuts' },
        after: { allergies: 'shellfish' },
        ip: null,
        sensitiveFields: ['allergies'],
      }),
    );
    const [row] = await rowsFor('athlete.update');
    expect(row!.changes).toEqual({ allergies: { redacted: true } });
  });

  it('leaves no row when the transaction rolls back', async () => {
    await expect(
      connection.db.transaction(async (tx) => {
        await recordAudit(tx, {
          actor: fullActor(),
          action: 'role.grant',
          entity: 'user',
          entityId,
          ip: null,
        });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await rowsFor('role.grant')).toHaveLength(0);
  });

  it('rejects UPDATE and DELETE on audit_logs', async () => {
    await connection.db.transaction((tx) =>
      recordAudit(tx, {
        actor: null,
        action: 'user.deactivate',
        entity: 'user',
        entityId,
        ip: null,
      }),
    );
    for (const statement of [
      sql`UPDATE audit_logs SET action = 'x'`,
      sql`DELETE FROM audit_logs`,
    ]) {
      await expect(connection.db.execute(statement)).rejects.toThrow();
    }
    expect(await rowsFor('user.deactivate')).toHaveLength(1);
  });
});
