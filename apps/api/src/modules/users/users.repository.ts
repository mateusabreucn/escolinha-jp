import type { StoredRole } from '@escolinha/shared';
import { and, asc, count, eq, ilike, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { coaches, people, userRoles, users } from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

export type UserStatus = (typeof users.$inferSelect)['status'];

/** A user with their person's name and stored roles (in STORED_ROLES order). */
export interface UserRecord {
  id: string;
  personId: string;
  fullName: string;
  email: string;
  status: UserStatus;
  hasPassword: boolean;
  createdAt: Date;
  lastLoginAt: Date | null;
  roles: StoredRole[];
}

const userColumns = {
  id: users.id,
  personId: users.personId,
  fullName: people.fullName,
  email: users.email,
  status: users.status,
  hasPassword: sql<boolean>`${users.passwordHash} is not null`,
  createdAt: users.createdAt,
  lastLoginAt: users.lastLoginAt,
};

/** Roles per user id, each list in STORED_ROLES order (Postgres sorts an enum by declaration). */
async function rolesByUser(db: DbExecutor, userIds: string[]): Promise<Map<string, StoredRole[]>> {
  const result = new Map<string, StoredRole[]>(userIds.map((id) => [id, []]));
  if (userIds.length === 0) return result;
  const rows = await db
    .select({ userId: userRoles.userId, role: userRoles.role })
    .from(userRoles)
    .where(inArray(userRoles.userId, userIds))
    .orderBy(asc(userRoles.role));
  for (const row of rows) result.get(row.userId)?.push(row.role);
  return result;
}

/** `%`, `_` and `\` typed in a search match themselves, not as LIKE wildcards. */
function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

export interface UserListFilter {
  search?: string | undefined;
  role?: StoredRole | undefined;
  status?: UserStatus | undefined;
  limit: number;
  offset: number;
}

export async function listUsers(
  db: DbExecutor,
  filter: UserListFilter,
): Promise<{ rows: UserRecord[]; total: number }> {
  const conditions: SQL[] = [isNull(users.deletedAt)];
  if (filter.search) {
    const pattern = containsPattern(filter.search);
    const match = or(ilike(people.fullName, pattern), ilike(users.email, pattern));
    if (match) conditions.push(match);
  }
  if (filter.role) {
    conditions.push(
      inArray(
        users.id,
        db
          .select({ userId: userRoles.userId })
          .from(userRoles)
          .where(eq(userRoles.role, filter.role)),
      ),
    );
  }
  if (filter.status) conditions.push(eq(users.status, filter.status));
  const where = and(...conditions);

  const [totals] = await db
    .select({ total: count() })
    .from(users)
    .innerJoin(people, eq(people.id, users.personId))
    .where(where);
  const rows = await db
    .select(userColumns)
    .from(users)
    .innerJoin(people, eq(people.id, users.personId))
    .where(where)
    .orderBy(asc(people.fullName), asc(users.id))
    .limit(filter.limit)
    .offset(filter.offset);
  const roles = await rolesByUser(
    db,
    rows.map((row) => row.id),
  );
  return {
    rows: rows.map((row) => ({ ...row, roles: roles.get(row.id) ?? [] })),
    total: totals?.total ?? 0,
  };
}

/** The user with this id (not soft-deleted), or undefined. */
export async function findUser(db: DbExecutor, userId: string): Promise<UserRecord | undefined> {
  const [row] = await db
    .select(userColumns)
    .from(users)
    .innerJoin(people, eq(people.id, users.personId))
    .where(and(eq(users.id, userId), isNull(users.deletedAt)));
  if (!row) return undefined;
  const roles = await rolesByUser(db, [row.id]);
  return { ...row, roles: roles.get(row.id) ?? [] };
}

/**
 * Same as `findUser`, but locks the user's row until the transaction ends, so two changes to one
 * user run one after the other. Same lock as the token service takes on `users`.
 */
export async function lockUserRecord(
  tx: DbTransaction,
  userId: string,
): Promise<UserRecord | undefined> {
  const [row] = await tx
    .select(userColumns)
    .from(users)
    .innerJoin(people, eq(people.id, users.personId))
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .for('update', { of: users });
  if (!row) return undefined;
  const roles = await rolesByUser(tx, [row.id]);
  return { ...row, roles: roles.get(row.id) ?? [] };
}

/**
 * Serializes every change that can take `admin` away from someone (role changes, deactivation,
 * the bootstrap seed) for the rest of the transaction. Counting active admins after this lock
 * sees every earlier such change, so two admins demoting each other can't both succeed (M3-D13).
 */
export async function lockAdminChanges(tx: DbTransaction): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('escolinha.users.admin_changes'))`);
}

/** Active, not deleted users holding `admin`, other than `exceptUserId`. */
export async function countActiveAdminsExcept(
  tx: DbTransaction,
  exceptUserId: string,
): Promise<number> {
  const [row] = await tx
    .select({ total: count() })
    .from(userRoles)
    .innerJoin(users, eq(users.id, userRoles.userId))
    .where(
      and(
        eq(userRoles.role, 'admin'),
        eq(users.status, 'active'),
        isNull(users.deletedAt),
        ne(users.id, exceptUserId),
      ),
    );
  return row?.total ?? 0;
}

/** Whether any user that is not deleted holds `admin`, whatever their status. */
export async function anyUserHoldsAdmin(tx: DbTransaction): Promise<boolean> {
  const [row] = await tx
    .select({ total: count() })
    .from(userRoles)
    .innerJoin(users, eq(users.id, userRoles.userId))
    .where(and(eq(userRoles.role, 'admin'), isNull(users.deletedAt)));
  return (row?.total ?? 0) > 0;
}

/** Whether a user (deleted or not) already has this login email; emails are unique for good. */
export async function emailInUse(db: DbExecutor, email: string): Promise<boolean> {
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  return row !== undefined;
}

export async function insertPersonAndUser(
  tx: DbTransaction,
  values: { fullName: string; email: string },
): Promise<{ userId: string; personId: string }> {
  const [person] = await tx
    .insert(people)
    .values({ fullName: values.fullName })
    .returning({ id: people.id });
  if (!person) throw new Error('people insert returned no row');
  const [user] = await tx
    .insert(users)
    .values({ personId: person.id, email: values.email, status: 'invited' })
    .returning({ id: users.id });
  if (!user) throw new Error('users insert returned no row');
  return { userId: user.id, personId: person.id };
}

/** An invited login for a person who already exists (enrollment approval, M4-D9). */
export async function insertUser(
  tx: DbTransaction,
  values: { personId: string; email: string },
): Promise<string> {
  const [user] = await tx
    .insert(users)
    .values({ personId: values.personId, email: values.email, status: 'invited' })
    .returning({ id: users.id });
  if (!user) throw new Error('users insert returned no row');
  return user.id;
}

/** Login email of each of these people that has a login (deleted or not: one login per person). */
export async function loginEmailsOfPeople(
  db: DbExecutor,
  personIds: string[],
): Promise<Map<string, string>> {
  if (personIds.length === 0) return new Map();
  const rows = await db
    .select({ personId: users.personId, email: users.email })
    .from(users)
    .where(inArray(users.personId, personIds));
  return new Map(rows.map((row) => [row.personId, row.email]));
}

/** A person's login (deleted or not: one login per person), locked until the transaction ends. */
export async function lockLoginOfPerson(
  tx: DbTransaction,
  personId: string,
): Promise<{ id: string; email: string; status: UserStatus; deleted: boolean } | undefined> {
  const [row] = await tx
    .select({ id: users.id, email: users.email, status: users.status, deletedAt: users.deletedAt })
    .from(users)
    .where(eq(users.personId, personId))
    .for('update');
  if (!row) return undefined;
  return { id: row.id, email: row.email, status: row.status, deleted: row.deletedAt !== null };
}

/** Status of the login of each of these people that has one; a deleted login counts as inactive. */
export async function loginStatusesOfPeople(
  db: DbExecutor,
  personIds: string[],
): Promise<Map<string, UserStatus>> {
  if (personIds.length === 0) return new Map();
  const rows = await db
    .select({ personId: users.personId, status: users.status, deletedAt: users.deletedAt })
    .from(users)
    .where(inArray(users.personId, personIds));
  return new Map(
    rows.map((row) => [row.personId, row.deletedAt === null ? row.status : 'inactive']),
  );
}

/** Owner (person id) of each of these emails that is already a login (emails are unique for good). */
export async function loginOwnersOfEmails(
  db: DbExecutor,
  emails: string[],
): Promise<Map<string, string>> {
  if (emails.length === 0) return new Map();
  const rows = await db
    .select({ personId: users.personId, email: users.email })
    .from(users)
    .where(inArray(users.email, emails));
  return new Map(rows.map((row) => [row.email, row.personId]));
}

export async function insertRoles(
  tx: DbTransaction,
  userId: string,
  roles: readonly StoredRole[],
  grantedBy: string | null,
): Promise<void> {
  if (roles.length === 0) return;
  await tx.insert(userRoles).values(roles.map((role) => ({ userId, role, grantedBy })));
}

/**
 * The user's `coaches` row (M5-D4), created once: a user granted `coach` again after a revoke
 * keeps the row they had (`coaches.user_id` is unique).
 */
export async function ensureCoachProfile(tx: DbTransaction, userId: string): Promise<void> {
  await tx.insert(coaches).values({ userId }).onConflictDoNothing({ target: coaches.userId });
}

export async function deleteRoles(
  tx: DbTransaction,
  userId: string,
  roles: readonly StoredRole[],
): Promise<void> {
  if (roles.length === 0) return;
  await tx
    .delete(userRoles)
    .where(and(eq(userRoles.userId, userId), inArray(userRoles.role, [...roles])));
}

export async function updateUserEmail(
  tx: DbTransaction,
  userId: string,
  email: string,
): Promise<void> {
  await tx.update(users).set({ email }).where(eq(users.id, userId));
}

export async function updateUserStatus(
  tx: DbTransaction,
  userId: string,
  status: UserStatus,
): Promise<void> {
  await tx.update(users).set({ status }).where(eq(users.id, userId));
}

export async function updatePersonName(
  tx: DbTransaction,
  personId: string,
  fullName: string,
): Promise<void> {
  await tx.update(people).set({ fullName }).where(eq(people.id, personId));
}

/** A Postgres unique violation (two requests creating the same email at once). */
export function isUniqueViolation(error: unknown): boolean {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  return (cause as { code?: unknown } | undefined)?.code === '23505';
}
