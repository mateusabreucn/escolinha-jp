import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createDb, type DbConnection } from '../client.js';
import {
  auditLogs,
  authSessions,
  emailOutbox,
  people,
  userRoles,
  userTokens,
  users,
} from './index.js';

describe('identity schema', () => {
  let database: TestDatabase;
  let connection: DbConnection;

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
  });
  afterAll(async () => {
    await connection.close();
    await database.stop();
  });

  const db = () => connection.db;
  let counter = 0;

  async function insertUser(email = `user${++counter}@example.com`) {
    const [person] = await db().insert(people).values({ fullName: 'Maria Silva' }).returning();
    const [user] = await db().insert(users).values({ personId: person!.id, email }).returning();
    return { person: person!, user: user! };
  }

  /** Postgres errors surface wrapped by drizzle; the driver error is in `cause`. */
  async function rejection(promise: PromiseLike<unknown>): Promise<string> {
    try {
      await promise;
    } catch (error) {
      const cause = (error as { cause?: { message?: string; code?: string } }).cause;
      return `${cause?.code ?? ''} ${cause?.message ?? (error as Error).message}`;
    }
    throw new Error('expected the statement to be rejected');
  }

  it('inserts and reads a person with defaults', async () => {
    const [person] = await db()
      .insert(people)
      .values({ fullName: 'João Souza', cpf: '12345678901', sex: 'male', addressState: 'GO' })
      .returning();
    expect(person!.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(person!.createdAt).toBeInstanceOf(Date);
    expect(person!.deletedAt).toBeNull();
  });

  it('rejects a duplicate CPF', async () => {
    await db().insert(people).values({ fullName: 'A', cpf: '11111111111' });
    expect(
      await rejection(db().insert(people).values({ fullName: 'B', cpf: '11111111111' })),
    ).toContain('23505');
  });

  it('creates an invited user with no password and reads it back', async () => {
    const { user } = await insertUser();
    expect(user.status).toBe('invited');
    expect(user.passwordHash).toBeNull();
    expect(user.lastLoginAt).toBeNull();
  });

  it('rejects a duplicate email in a different case', async () => {
    await insertUser('dup@example.com');
    const { person } = await insertUser();
    const message = await rejection(
      db().execute(sql`update users set email = 'DUP@example.com' where person_id = ${person.id}`),
    );
    expect(message).toMatch(/23505|23514/);
  });

  it('rejects an email that is not stored lower-case', async () => {
    const [person] = await db().insert(people).values({ fullName: 'C' }).returning();
    const message = await rejection(
      db().insert(users).values({ personId: person!.id, email: 'Mixed@Example.com' }),
    );
    expect(message).toContain('23514');
  });

  it('allows only one user per person', async () => {
    const { person } = await insertUser();
    expect(
      await rejection(
        db().insert(users).values({ personId: person.id, email: 'second@example.com' }),
      ),
    ).toContain('23505');
  });

  it('stores roles and rejects the same role twice for a user', async () => {
    const { user } = await insertUser();
    await db().insert(userRoles).values({ userId: user.id, role: 'coach' });
    const rows = await db().select().from(userRoles).where(eq(userRoles.userId, user.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.grantedAt).toBeInstanceOf(Date);
    expect(
      await rejection(db().insert(userRoles).values({ userId: user.id, role: 'coach' })),
    ).toContain('23505');
  });

  it('rejects a role outside the stored roles', async () => {
    const { user } = await insertUser();
    const message = await rejection(
      db().execute(sql`insert into user_roles (user_id, role) values (${user.id}, 'athlete')`),
    );
    expect(message).toContain('22P02');
  });

  it('stores a session with a nullable last_used_at and a unique token hash', async () => {
    const { user } = await insertUser();
    const values = {
      userId: user.id,
      tokenHash: 'hash-session-1',
      ip: '203.0.113.7',
      userAgent: 'vitest',
      expiresAt: new Date(Date.now() + 86_400_000),
    };
    const [session] = await db().insert(authSessions).values(values).returning();
    expect(session!.lastUsedAt).toBeNull();
    expect(session!.revokedAt).toBeNull();
    expect(session!.ip).toBe('203.0.113.7');
    expect(await rejection(db().insert(authSessions).values(values))).toContain('23505');
  });

  it('stores one-time tokens and enforces the token_type enum', async () => {
    const { user } = await insertUser();
    const [token] = await db()
      .insert(userTokens)
      .values({
        userId: user.id,
        type: 'invite',
        tokenHash: 'hash-token-1',
        expiresAt: new Date(Date.now() + 3_600_000),
      })
      .returning();
    expect(token!.usedAt).toBeNull();
    const message = await rejection(
      db().execute(
        sql`insert into user_tokens (user_id, type, token_hash, expires_at)
            values (${user.id}, 'magic_link', 'hash-token-2', now())`,
      ),
    );
    expect(message).toContain('22P02');
  });

  it('stores email_outbox rows and accepts the suppressed status', async () => {
    const [row] = await db()
      .insert(emailOutbox)
      .values({ toEmail: 'a@example.com', template: 'invite', payload: { link: 'x' } })
      .returning();
    expect(row!.status).toBe('queued');
    expect(row!.attempts).toBe(0);
    await db().update(emailOutbox).set({ status: 'suppressed' }).where(eq(emailOutbox.id, row!.id));
    const [after] = await db().select().from(emailOutbox).where(eq(emailOutbox.id, row!.id));
    expect(after!.status).toBe('suppressed');
  });

  describe('audit_logs', () => {
    async function insertAudit() {
      const { user } = await insertUser();
      const [row] = await db()
        .insert(auditLogs)
        .values({
          actorUserId: user.id,
          action: 'role.grant',
          entity: 'user',
          entityId: user.id,
          changes: { role: ['-', 'coach'] },
          ip: '203.0.113.9',
        })
        .returning();
      return { user, row: row! };
    }

    it('appends and reads rows with an increasing id', async () => {
      const first = (await insertAudit()).row;
      const second = (await insertAudit()).row;
      expect(Number(second.id)).toBeGreaterThan(Number(first.id));
      expect(first.createdAt).toBeInstanceOf(Date);
    });

    it('rejects UPDATE', async () => {
      const { row } = await insertAudit();
      const message = await rejection(
        db().update(auditLogs).set({ action: 'tampered' }).where(eq(auditLogs.id, row.id)),
      );
      expect(message).toContain('append-only');
      const [unchanged] = await db().select().from(auditLogs).where(eq(auditLogs.id, row.id));
      expect(unchanged!.action).toBe('role.grant');
    });

    it('rejects DELETE', async () => {
      const { row } = await insertAudit();
      expect(await rejection(db().delete(auditLogs).where(eq(auditLogs.id, row.id)))).toContain(
        'append-only',
      );
      const rows = await db().select().from(auditLogs).where(eq(auditLogs.id, row.id));
      expect(rows).toHaveLength(1);
    });

    it('rejects TRUNCATE', async () => {
      expect(await rejection(db().execute(sql`truncate table audit_logs`))).toContain(
        'append-only',
      );
    });
  });

  it('refuses to delete a user that still has sessions', async () => {
    const { user } = await insertUser();
    await db()
      .insert(authSessions)
      .values({
        userId: user.id,
        tokenHash: 'hash-session-fk',
        expiresAt: new Date(Date.now() + 1000),
      });
    expect(await rejection(db().delete(users).where(eq(users.id, user.id)))).toContain('23503');
  });
});
