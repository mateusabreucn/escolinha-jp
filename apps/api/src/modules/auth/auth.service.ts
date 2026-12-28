import { isIP } from 'node:net';
import {
  can,
  derivedRolesOf,
  isPasswordExpired,
  type Actor,
  type DerivedRole,
} from '@escolinha/shared';
import type { Db } from '../../db/client.js';
import { notFound, rateLimited, unauthorized } from '../../http/errors.js';
import { localDay } from '../../lib/rio-verde-date.js';
import {
  findAthleteNames,
  findCoachedAthleteIds,
  findCoachId,
  findDerivedLinks,
  findLoginCandidate,
  findPasswordState,
  findSessionById,
  findSessionByTokenHash,
  findSessionOwner,
  findStoredRoles,
  findUserProfile,
  insertSession,
  listActiveSessions,
  revokeSession,
  revokeSessionsOfUser,
  updateLastLogin,
  updateSessionTimes,
  type DbExecutor,
  type SessionWithUser,
} from './auth.repository.js';
import type { LoginFailureCounter } from './login-failures.js';
import { verifyPassword } from './password.js';
import { isSessionUsable, newSessionTimes, sessionRefresh } from './session-expiry.js';
import { generateSessionToken, hashSessionToken } from './session-token.js';

export { hashPassword, verifyPassword } from './password.js';

const USER_AGENT_MAX = 512;

export interface SessionMeta {
  ip: string | null;
  userAgent: string | null;
}

export interface CreatedSession {
  /** The raw token: goes into the cookie only, never into logs or the database. */
  token: string;
  sessionId: string;
  expiresAt: Date;
}

/**
 * Opens a session for a user who has just proven who they are (login, invite acceptance). The
 * caller sets the cookie with `setSessionCookie`. Stores only the token's SHA-256 (M3-D2).
 */
export async function createSession(
  db: DbExecutor,
  userId: string,
  meta: SessionMeta,
  now: Date = new Date(),
): Promise<CreatedSession> {
  const token = generateSessionToken();
  const times = newSessionTimes(now);
  const sessionId = await insertSession(db, {
    userId,
    tokenHash: hashSessionToken(token),
    ip: meta.ip !== null && isIP(meta.ip) !== 0 ? meta.ip : null,
    userAgent: meta.userAgent?.slice(0, USER_AGENT_MAX) ?? null,
    ...times,
  });
  return { token, sessionId, expiresAt: times.expiresAt };
}

/**
 * Ends every session of a user, except `exceptSessionId` when given (password reset and
 * deactivation pass none; "Sair de todos os outros dispositivos" keeps the current one).
 * Returns how many sessions it revoked.
 */
export async function revokeUserSessions(
  db: DbExecutor,
  userId: string,
  exceptSessionId?: string,
  now: Date = new Date(),
): Promise<number> {
  return revokeSessionsOfUser(db, userId, exceptSessionId, now);
}

export interface ResolvedSession {
  actor: Actor;
  sessionId: string;
  /** Set when this request slid the expiry: the cookie must be sent again with it. */
  refreshedExpiresAt: Date | null;
  /**
   * The user's password expired at `derivedAt` (DEV-339): read from the user on every request,
   * never stored on the session, so a new password counts on the very next request.
   */
  passwordExpired: boolean;
}

/**
 * The actor behind a session cookie, or null when the session is unknown, ended or the user is
 * not active. `derivedAt` is the app clock: the moment the coached athletes are computed for
 * (M5-D1: "today" in Rio Verde) and the password expiry is checked against (DEV-339, the clock a
 * changed password is dated with). It defaults to `now` and only differs when a test fixes it.
 */
export async function resolveSession(
  db: Db,
  token: string,
  now: Date = new Date(),
  derivedAt: Date = now,
): Promise<ResolvedSession | null> {
  const found = await findSessionByTokenHash(db, hashSessionToken(token));
  if (!isUsable(found, now)) return null;

  const refresh = sessionRefresh(found, now);
  if (refresh) await updateSessionTimes(db, found.sessionId, refresh);

  return {
    actor: await actorOf(db, found, derivedAt),
    sessionId: found.sessionId,
    refreshedExpiresAt: refresh?.expiresAt ?? null,
    passwordExpired: isPasswordExpired(found.passwordExpiresAt, derivedAt),
  };
}

/**
 * The actor of a session already resolved, read again with `db` (a transaction): null when the
 * session or its user no longer counts. For work that waits between the request's checks and its
 * writes (DEV-359). Refreshes nothing.
 */
export async function reloadSession(
  db: DbExecutor,
  sessionId: string,
  now: Date,
  derivedAt: Date,
): Promise<{ actor: Actor; passwordExpired: boolean } | null> {
  const found = await findSessionById(db, sessionId);
  if (!isUsable(found, now)) return null;
  return {
    actor: await actorOf(db, found, derivedAt),
    passwordExpired: isPasswordExpired(found.passwordExpiresAt, derivedAt),
  };
}

function isUsable(found: SessionWithUser | undefined, now: Date): found is SessionWithUser {
  return (
    found !== undefined &&
    isSessionUsable(found, now) &&
    found.userStatus === 'active' &&
    found.userDeletedAt === null
  );
}

async function actorOf(db: DbExecutor, found: SessionWithUser, derivedAt: Date): Promise<Actor> {
  const roles = await findStoredRoles(db, found.userId);
  return {
    userId: found.userId,
    personId: found.personId,
    roles,
    derived: {
      ...(await loadDerived(db, found.personId)),
      coachedAthleteIds: await loadCoachedAthleteIds(db, found.userId, roles, derivedAt),
    },
  };
}

/**
 * The athletes the person acts for, read fresh on every request (M4-D6): nothing is cached and
 * no "current context" is kept server-side, so a new or removed link counts on the next request.
 */
export async function loadDerived(db: DbExecutor, personId: string): Promise<Actor['derived']> {
  const links = await findDerivedLinks(db, personId);
  const athleteIds = new Set<string>();
  const guardianOfAthleteIds = new Set<string>();
  for (const link of links) {
    (link.relation === 'self' ? athleteIds : guardianOfAthleteIds).add(link.athleteId);
  }
  return { athleteIds: [...athleteIds], guardianOfAthleteIds: [...guardianOfAthleteIds] };
}

/**
 * The athletes a coach coaches now (M5-D1), read fresh on every request like `loadDerived`. Only
 * for users holding the `coach` role: a user who lost it gets an empty list, whatever rows remain.
 * "Today" is the calendar day in Rio Verde at `now`.
 */
export async function loadCoachedAthleteIds(
  db: DbExecutor,
  userId: string,
  roles: readonly Actor['roles'][number][],
  now: Date,
): Promise<string[]> {
  if (!roles.includes('coach')) return [];
  return findCoachedAthleteIds(db, userId, localDay(now));
}

/** The derived lists the panel receives: never `coachedAthleteIds` (M5 spec §5). */
export interface PublicDerived {
  athleteIds: string[];
  guardianOfAthleteIds: string[];
}

export interface CurrentUser {
  id: string;
  personId: string;
  fullName: string;
  email: string;
  roles: Actor['roles'];
  derived: PublicDerived;
  /**
   * The password has expired (DEV-339): until it is changed, every route but the few in
   * `PASSWORD_EXPIRED_ALLOWED_ROUTES` answers 403 `password_expired`. Sent only after a correct
   * password, so a refused login never tells whether the password had expired.
   */
  passwordExpired: boolean;
}

export interface ActingFor {
  athleteId: string;
  fullName: string;
  relation: 'self' | 'guardian';
}

/**
 * `GET /auth/me`: the current user plus whose area they may open (the context switcher), and for
 * a coach their `coaches` row id and how many athletes they coach (a count, never the list).
 */
export interface CurrentUserWithContexts extends CurrentUser {
  derivedRoles: DerivedRole[];
  actingFor: ActingFor[];
  coachId: string | null;
  coachedAthleteCount: number;
  /** Whether `GET /me/photo` has a photo to answer (DEV-356). */
  hasPhoto: boolean;
  /** ISO 8601; null while no date is stored (DEV-338). */
  passwordExpiresAt: string | null;
}

const byName = new Intl.Collator('pt-BR', { sensitivity: 'base' });

/**
 * One row per athlete the actor acts for, from the same `actor.derived` this request is checked
 * with: their own record first, then linked athletes by name (pt-BR order). An athlete who is
 * somehow also listed as their own guardian appears once, as `self`.
 */
export async function listActingFor(db: DbExecutor, actor: Actor): Promise<ActingFor[]> {
  const { athleteIds, guardianOfAthleteIds } = actor.derived;
  const names = new Map(
    (await findAthleteNames(db, [...new Set([...athleteIds, ...guardianOfAthleteIds])])).map(
      (row) => [row.athleteId, row.fullName],
    ),
  );
  const rows = (ids: readonly string[], relation: ActingFor['relation']): ActingFor[] =>
    ids.flatMap((athleteId) => {
      const fullName = names.get(athleteId);
      return fullName === undefined ? [] : [{ athleteId, fullName, relation }];
    });
  const sorted = (list: ActingFor[]) =>
    list.sort(
      (a, b) => byName.compare(a.fullName, b.fullName) || (a.athleteId < b.athleteId ? -1 : 1),
    );

  const self = new Set(athleteIds);
  return [
    ...sorted(rows(athleteIds, 'self')),
    ...sorted(
      rows(
        guardianOfAthleteIds.filter((id) => !self.has(id)),
        'guardian',
      ),
    ),
  ];
}

/** `now` is the app clock the password expiry is checked against (DEV-339). */
export async function getCurrentUser(
  db: DbExecutor,
  actor: Actor,
  now: Date = new Date(),
): Promise<CurrentUserWithContexts> {
  const profile = await findUserProfile(db, actor.userId);
  if (!profile) throw unauthorized();
  const isCoach = actor.roles.includes('coach');
  const passwordExpiresAt = (await findPasswordState(db, actor.userId))?.passwordExpiresAt ?? null;
  return {
    ...profile,
    roles: actor.roles,
    // Picked field by field: the coached list stays on the server.
    derived: {
      athleteIds: actor.derived.athleteIds,
      guardianOfAthleteIds: actor.derived.guardianOfAthleteIds,
    },
    derivedRoles: derivedRolesOf(actor.derived),
    actingFor: await listActingFor(db, actor),
    coachId: isCoach ? ((await findCoachId(db, actor.userId)) ?? null) : null,
    coachedAthleteCount: isCoach ? (actor.derived.coachedAthleteIds?.length ?? 0) : 0,
    passwordExpiresAt: passwordExpiresAt?.toISOString() ?? null,
    passwordExpired: isPasswordExpired(passwordExpiresAt, now),
  };
}

export interface LoginInput {
  email: string;
  password: string;
  ip: string;
  userAgent: string | null;
  /** The session the browser already carried, if any: replaced by the new one. */
  previousSessionId: string | null;
}

/** Every refused password check, at login and at a change while logged in: one 401, no hint. */
export const invalidCredentials = () =>
  unauthorized('invalid_credentials', 'E-mail ou senha incorretos.');

/**
 * Email + password login (M3-D5, M3-D9). Every failure looks the same: an unknown email, a wrong
 * password, an invited or inactive user all run exactly one hash and answer the same 401. An
 * expired password still logs in (DEV-339): the answer says `passwordExpired: true` and the
 * session is limited until the password is changed. `appNow` is the app clock that expiry is
 * checked against; sessions keep the real clock `now`.
 */
export async function login(
  db: Db,
  failures: LoginFailureCounter,
  input: LoginInput,
  now: Date = new Date(),
  appNow: Date = now,
): Promise<{ session: CreatedSession; user: CurrentUser }> {
  if (failures.isBlocked(input.email, input.ip)) throw rateLimited();

  const candidate = await findLoginCandidate(db, input.email);
  const matches = await verifyPassword(candidate?.passwordHash, input.password);
  if (!candidate || !matches || candidate.status !== 'active') {
    failures.recordFailure(input.email, input.ip);
    throw invalidCredentials();
  }
  failures.clear(input.email, input.ip);

  return db.transaction(async (tx) => {
    if (input.previousSessionId !== null) await revokeSession(tx, input.previousSessionId, now);
    const session = await createSession(
      tx,
      candidate.id,
      { ip: input.ip, userAgent: input.userAgent },
      now,
    );
    await updateLastLogin(tx, candidate.id, now);
    const roles = await findStoredRoles(tx, candidate.id);
    const profile = await findUserProfile(tx, candidate.id);
    if (!profile) throw invalidCredentials();
    const user: CurrentUser = {
      ...profile,
      roles,
      derived: await loadDerived(tx, profile.personId),
      passwordExpired: isPasswordExpired(candidate.passwordExpiresAt, appNow),
    };
    return { session, user };
  });
}

export async function logout(db: DbExecutor, sessionId: string, now: Date = new Date()) {
  await revokeSession(db, sessionId, now);
}

export interface OwnSession {
  id: string;
  createdAt: string;
  lastUsedAt: string | null;
  ip: string | null;
  userAgent: string | null;
  current: boolean;
}

export async function listOwnSessions(
  db: DbExecutor,
  actor: Actor,
  currentSessionId: string,
  now: Date = new Date(),
): Promise<OwnSession[]> {
  // The list is always the actor's own: the owner checked is the actor themselves.
  if (!can(actor, 'sessions.list', { userId: actor.userId })) throw notFound();
  const rows = await listActiveSessions(db, actor.userId, now);
  return rows.map((row) => ({
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    ip: row.ip,
    userAgent: row.userAgent,
    current: row.id === currentSessionId,
  }));
}

/**
 * Revokes one of the actor's own sessions. Another user's session, an unknown id and an already
 * ended session all answer 404, so the route never confirms that someone else's session exists.
 */
export async function revokeOwnSession(
  db: DbExecutor,
  actor: Actor,
  sessionId: string,
  now: Date = new Date(),
): Promise<void> {
  const session = await findSessionOwner(db, sessionId);
  if (
    !session ||
    !can(actor, 'sessions.revoke', { userId: session.userId }) ||
    !isSessionUsable(session, now)
  ) {
    throw notFound();
  }
  await revokeSession(db, session.id, now);
}

/** "Sair de todos os outros dispositivos": every own session but the current one. */
export async function revokeOtherOwnSessions(
  db: DbExecutor,
  actor: Actor,
  currentSessionId: string,
  now: Date = new Date(),
): Promise<void> {
  if (!can(actor, 'sessions.revoke', { userId: actor.userId })) throw notFound();
  await revokeUserSessions(db, actor.userId, currentSessionId, now);
}
