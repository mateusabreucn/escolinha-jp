import type { StoredRole } from '@escolinha/shared';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  ne,
  notInArray,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import {
  athleteGuardians,
  athletes,
  authSessions,
  coaches,
  groupCoaches,
  groupMembers,
  groups,
  passwordHistory,
  people,
  trainingAssignments,
  userRoles,
  users,
  userTokens,
} from '../../db/schema/index.js';

export type DbTransaction = Parameters<Parameters<Db['transaction']>[0]>[0];
/** A connection or an open transaction: services pass whichever they hold. */
export type DbExecutor = Db | DbTransaction;

export interface LoginCandidate {
  id: string;
  passwordHash: string | null;
  status: 'invited' | 'active' | 'inactive';
  passwordExpiresAt: Date | null;
}

export async function findLoginCandidate(
  db: DbExecutor,
  email: string,
): Promise<LoginCandidate | undefined> {
  const [row] = await db
    .select({
      id: users.id,
      passwordHash: users.passwordHash,
      status: users.status,
      passwordExpiresAt: users.passwordExpiresAt,
    })
    .from(users)
    .where(and(eq(users.email, email), isNull(users.deletedAt)));
  return row;
}

export async function updateLastLogin(db: DbExecutor, userId: string, at: Date): Promise<void> {
  await db.update(users).set({ lastLoginAt: at }).where(eq(users.id, userId));
}

export interface SessionWithUser {
  sessionId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  userId: string;
  personId: string;
  userStatus: 'invited' | 'active' | 'inactive';
  userDeletedAt: Date | null;
  passwordExpiresAt: Date | null;
}

export async function findSessionByTokenHash(
  db: DbExecutor,
  tokenHash: string,
): Promise<SessionWithUser | undefined> {
  return findSessionWithUser(db, eq(authSessions.tokenHash, tokenHash));
}

export async function findSessionById(
  db: DbExecutor,
  sessionId: string,
): Promise<SessionWithUser | undefined> {
  return findSessionWithUser(db, eq(authSessions.id, sessionId));
}

async function findSessionWithUser(
  db: DbExecutor,
  condition: SQL,
): Promise<SessionWithUser | undefined> {
  const [row] = await db
    .select({
      sessionId: authSessions.id,
      expiresAt: authSessions.expiresAt,
      revokedAt: authSessions.revokedAt,
      lastUsedAt: authSessions.lastUsedAt,
      userId: users.id,
      personId: users.personId,
      userStatus: users.status,
      userDeletedAt: users.deletedAt,
      passwordExpiresAt: users.passwordExpiresAt,
    })
    .from(authSessions)
    .innerJoin(users, eq(users.id, authSessions.userId))
    .where(condition);
  return row;
}

/** In STORED_ROLES order: Postgres sorts an enum by its declaration order. */
export async function findStoredRoles(db: DbExecutor, userId: string): Promise<StoredRole[]> {
  const rows = await db
    .select({ role: userRoles.role })
    .from(userRoles)
    .where(eq(userRoles.userId, userId))
    .orderBy(asc(userRoles.role));
  return rows.map((row) => row.role);
}

export interface DerivedLink {
  athleteId: string;
  relation: 'self' | 'guardian';
}

/**
 * The athletes a person acts for, loaded on every request (M4-D6): their own athlete record
 * (`athletes.person_id`, unique) and every athlete they are a guardian of
 * (`athlete_guardians.guardian_person_id`, served by `athlete_guardians_guardian_person_id_idx`).
 * Active and inactive athletes alike: the policies decide what each one allows. One round trip.
 */
export async function findDerivedLinks(db: DbExecutor, personId: string): Promise<DerivedLink[]> {
  const own = db
    .select({
      athleteId: athletes.id,
      relation: sql<DerivedLink['relation']>`'self'`.as('relation'),
    })
    .from(athletes)
    .where(eq(athletes.personId, personId));
  const guarded = db
    .select({
      athleteId: athleteGuardians.athleteId,
      relation: sql<DerivedLink['relation']>`'guardian'`.as('relation'),
    })
    .from(athleteGuardians)
    .where(eq(athleteGuardians.guardianPersonId, personId));
  return own.unionAll(guarded);
}

/**
 * The athletes a coach coaches on `today` (M5-D1): open memberships (`left_at` empty) in every
 * active group the user is on as lead or assistant, plus the athletes of individual assignments
 * the user created, dated `today` or later. An `inactive` athlete is never coached (`on_leave`
 * is), and a deactivated group's open memberships count again once it is reactivated. Each athlete
 * once. One round trip; the caller runs it only for users holding the `coach` role, so an
 * ex-coach's kept rows give nothing.
 */
export async function findCoachedAthleteIds(
  db: DbExecutor,
  userId: string,
  today: string,
): Promise<string[]> {
  const inTheirGroups = db
    .select({ athleteId: groupMembers.athleteId })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .innerJoin(athletes, eq(athletes.id, groupMembers.athleteId))
    .innerJoin(groupCoaches, eq(groupCoaches.groupId, groupMembers.groupId))
    .innerJoin(coaches, eq(coaches.id, groupCoaches.coachId))
    .where(
      and(
        eq(coaches.userId, userId),
        isNull(groupMembers.leftAt),
        eq(groups.active, true),
        ne(athletes.status, 'inactive'),
      ),
    );
  const individual = db
    .select({ athleteId: athletes.id })
    .from(trainingAssignments)
    .innerJoin(athletes, eq(athletes.id, trainingAssignments.athleteId))
    .where(
      and(
        eq(trainingAssignments.createdBy, userId),
        gte(trainingAssignments.date, today),
        ne(athletes.status, 'inactive'),
      ),
    );
  const rows = await inTheirGroups.union(individual);
  return rows.map((row) => row.athleteId);
}

/** The user's `coaches` row id, kept after the role is removed (M5-D4); or undefined. */
export async function findCoachId(db: DbExecutor, userId: string): Promise<string | undefined> {
  const [row] = await db.select({ id: coaches.id }).from(coaches).where(eq(coaches.userId, userId));
  return row?.id;
}

/** Each athlete's full name, from their person. Unknown ids are left out. */
export async function findAthleteNames(
  db: DbExecutor,
  athleteIds: readonly string[],
): Promise<{ athleteId: string; fullName: string }[]> {
  if (athleteIds.length === 0) return [];
  return db
    .select({ athleteId: athletes.id, fullName: people.fullName })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(inArray(athletes.id, [...athleteIds]));
}

export async function findUserProfile(db: DbExecutor, userId: string) {
  const [row] = await db
    .select({
      id: users.id,
      personId: users.personId,
      email: users.email,
      fullName: people.fullName,
      hasPhoto: sql<boolean>`${people.photoFileId} is not null`,
    })
    .from(users)
    .innerJoin(people, eq(people.id, users.personId))
    .where(eq(users.id, userId));
  return row;
}

export interface NewSession {
  userId: string;
  tokenHash: string;
  ip: string | null;
  userAgent: string | null;
  expiresAt: Date;
  lastUsedAt: Date;
}

export async function insertSession(db: DbExecutor, values: NewSession): Promise<string> {
  const [row] = await db.insert(authSessions).values(values).returning({ id: authSessions.id });
  if (!row) throw new Error('auth_sessions insert returned no row');
  return row.id;
}

export async function updateSessionTimes(
  db: DbExecutor,
  sessionId: string,
  times: { expiresAt: Date; lastUsedAt: Date },
): Promise<void> {
  await db.update(authSessions).set(times).where(eq(authSessions.id, sessionId));
}

/** The session row with its owner, whatever its state; the service decides what to do with it. */
export async function findSessionOwner(db: DbExecutor, sessionId: string) {
  const [row] = await db
    .select({
      id: authSessions.id,
      userId: authSessions.userId,
      revokedAt: authSessions.revokedAt,
      expiresAt: authSessions.expiresAt,
    })
    .from(authSessions)
    .where(eq(authSessions.id, sessionId));
  return row;
}

export async function revokeSession(db: DbExecutor, sessionId: string, at: Date): Promise<void> {
  await db
    .update(authSessions)
    .set({ revokedAt: at })
    .where(and(eq(authSessions.id, sessionId), isNull(authSessions.revokedAt)));
}

/** Revokes the user's unrevoked sessions, except one when given. Returns how many it revoked. */
export async function revokeSessionsOfUser(
  db: DbExecutor,
  userId: string,
  exceptSessionId: string | undefined,
  at: Date,
): Promise<number> {
  const conditions = [eq(authSessions.userId, userId), isNull(authSessions.revokedAt)];
  if (exceptSessionId !== undefined) conditions.push(ne(authSessions.id, exceptSessionId));
  const rows = await db
    .update(authSessions)
    .set({ revokedAt: at })
    .where(and(...conditions))
    .returning({ id: authSessions.id });
  return rows.length;
}

export async function listActiveSessions(db: DbExecutor, userId: string, now: Date) {
  return db
    .select({
      id: authSessions.id,
      createdAt: authSessions.createdAt,
      lastUsedAt: authSessions.lastUsedAt,
      ip: authSessions.ip,
      userAgent: authSessions.userAgent,
    })
    .from(authSessions)
    .where(
      and(
        eq(authSessions.userId, userId),
        isNull(authSessions.revokedAt),
        gt(authSessions.expiresAt, now),
      ),
    )
    .orderBy(sql`${authSessions.lastUsedAt} desc nulls last`, desc(authSessions.createdAt));
}

export type UserTokenType = (typeof userTokens.$inferSelect)['type'];

export interface CredentialsTarget {
  id: string;
  email: string;
  status: 'invited' | 'active' | 'inactive';
  deletedAt: Date | null;
  /** The current argon2id hash; null while invited. Only compared, never returned or logged. */
  passwordHash: string | null;
}

/**
 * Locks the user's row until the transaction ends, so token creation, consumption and password
 * changes for one user run one at a time. Always taken before the user's token rows, so two flows
 * never wait on each other in opposite orders.
 */
export async function lockUser(
  tx: DbTransaction,
  userId: string,
): Promise<CredentialsTarget | undefined> {
  const [row] = await tx
    .select({
      id: users.id,
      email: users.email,
      status: users.status,
      deletedAt: users.deletedAt,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .where(eq(users.id, userId))
    .for('update');
  return row;
}

/** Ends every unused, unexpired token of this type for the user by expiring it now. */
export async function expireUnusedUserTokens(
  tx: DbTransaction,
  userId: string,
  type: UserTokenType,
  now: Date,
): Promise<void> {
  await tx
    .update(userTokens)
    .set({ expiresAt: now })
    .where(
      and(
        eq(userTokens.userId, userId),
        eq(userTokens.type, type),
        isNull(userTokens.usedAt),
        gt(userTokens.expiresAt, now),
      ),
    );
}

export async function insertUserToken(
  tx: DbTransaction,
  values: { userId: string; type: UserTokenType; tokenHash: string; expiresAt: Date },
): Promise<void> {
  await tx.insert(userTokens).values(values);
}

/** The owner of a token hash of this type, whatever the token's state; or undefined. */
export async function findUserTokenOwner(
  tx: DbTransaction,
  tokenHash: string,
  type: UserTokenType,
): Promise<string | undefined> {
  const [row] = await tx
    .select({ userId: userTokens.userId })
    .from(userTokens)
    .where(and(eq(userTokens.tokenHash, tokenHash), eq(userTokens.type, type)));
  return row?.userId;
}

/**
 * Marks the token used in one statement, only if it is still unused and unexpired, so two
 * requests racing with the same token can't both succeed. Returns the user id, or undefined.
 */
export async function markUserTokenUsed(
  tx: DbTransaction,
  tokenHash: string,
  type: UserTokenType,
  now: Date,
): Promise<string | undefined> {
  const [row] = await tx
    .update(userTokens)
    .set({ usedAt: now })
    .where(
      and(
        eq(userTokens.tokenHash, tokenHash),
        eq(userTokens.type, type),
        isNull(userTokens.usedAt),
        gt(userTokens.expiresAt, now),
      ),
    )
    .returning({ userId: userTokens.userId });
  return row?.userId;
}

export async function setUserPassword(
  tx: DbTransaction,
  userId: string,
  values: { passwordHash: string; status: 'active'; passwordExpiresAt: Date },
): Promise<void> {
  await tx.update(users).set(values).where(eq(users.id, userId));
}

export interface PasswordState {
  /** Only compared with argon2, never returned or logged. */
  passwordHash: string | null;
  /** Null while invited, or for a password stored before expiry dates existed. */
  passwordExpiresAt: Date | null;
}

export async function findPasswordState(
  db: DbExecutor,
  userId: string,
): Promise<PasswordState | undefined> {
  const [row] = await db
    .select({ passwordHash: users.passwordHash, passwordExpiresAt: users.passwordExpiresAt })
    .from(users)
    .where(eq(users.id, userId));
  return row;
}

/** The user's most recent remembered hashes, newest first, at most `limit`. */
export async function findRecentPasswordHashes(
  tx: DbTransaction,
  userId: string,
  limit: number,
): Promise<string[]> {
  const rows = await tx
    .select({ passwordHash: passwordHistory.passwordHash })
    .from(passwordHistory)
    .where(eq(passwordHistory.userId, userId))
    .orderBy(desc(passwordHistory.id))
    .limit(limit);
  return rows.map((row) => row.passwordHash);
}

/** Remembers a new hash, then deletes every row of the user beyond the newest `keep`. */
export async function recordPasswordHash(
  tx: DbTransaction,
  userId: string,
  passwordHash: string,
  keep: number,
  at: Date,
): Promise<void> {
  await tx.insert(passwordHistory).values({ userId, passwordHash, createdAt: at });
  const kept = tx
    .select({ id: passwordHistory.id })
    .from(passwordHistory)
    .where(eq(passwordHistory.userId, userId))
    .orderBy(desc(passwordHistory.id))
    .limit(keep);
  await tx
    .delete(passwordHistory)
    .where(and(eq(passwordHistory.userId, userId), notInArray(passwordHistory.id, kept)));
}
