import {
  can,
  PASSWORD_EQUALS_EMAIL_MESSAGE,
  PASSWORD_HISTORY_SIZE,
  PASSWORD_REUSED_MESSAGE,
  passwordExpiresAt,
  passwordMatchesEmail,
  passwordProblem,
  type Actor,
} from '@escolinha/shared';
import type { Db } from '../../db/client.js';
import { HttpError, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import { queueEmail } from '../email/email.service.js';
import {
  findLoginCandidate,
  findPasswordState,
  findRecentPasswordHashes,
  findStoredRoles,
  findUserProfile,
  lockUser,
  recordPasswordHash,
  revokeSession,
  setUserPassword,
  updateLastLogin,
  type CredentialsTarget,
  type DbTransaction,
} from './auth.repository.js';
import {
  createSession,
  invalidCredentials,
  loadDerived,
  revokeUserSessions,
  type CreatedSession,
  type CurrentUser,
  type SessionMeta,
} from './auth.service.js';
import { hashPassword, verifyPassword } from './password.js';
import { consumeUserToken, createUserToken, invalidToken } from './user-tokens.service.js';

/** Every password refusal: 400 `weak_password`, with a pt-BR message the panel shows as is. */
const weakPassword = (message: string) => new HttpError(400, 'weak_password', message);

/**
 * The shared rule (8 to 128 characters, upper, lower, digit, special), checked before any hashing
 * or token lookup, so a refused password costs nothing and says nothing about the token.
 */
function assertPasswordRule(password: string): void {
  const problem = passwordProblem(password);
  if (problem !== null) throw weakPassword(problem);
}

/** The email part of the rule, once the token's user is known. */
function assertNotEmail(password: string, email: string): void {
  if (passwordMatchesEmail(password, email)) throw weakPassword(PASSWORD_EQUALS_EMAIL_MESSAGE);
}

/** 422 `password_reused`: one message whichever remembered password matched. */
const passwordReused = () => new HttpError(422, 'password_reused', PASSWORD_REUSED_MESSAGE);

/**
 * Refuses a password equal to any of the user's last `PASSWORD_HISTORY_SIZE` (DEV-338): the
 * current hash first, then the remembered ones, each checked with argon2, never as plain text.
 * The current hash counts even with no history row (a password stored before the history).
 */
async function assertNotReused(
  tx: DbTransaction,
  user: CredentialsTarget,
  password: string,
): Promise<void> {
  const remembered = await findRecentPasswordHashes(tx, user.id, PASSWORD_HISTORY_SIZE);
  const hashes = [...new Set([user.passwordHash, ...remembered])]
    .filter((hash): hash is string => hash !== null)
    .slice(0, PASSWORD_HISTORY_SIZE);
  for (const hash of hashes) {
    if (await verifyPassword(hash, password)) throw passwordReused();
  }
}

/**
 * Stores a new password for the locked user: active, expiring one year from `now`, and
 * remembered in the history, which keeps only the newest `PASSWORD_HISTORY_SIZE` rows.
 * Returns the expiry.
 */
async function storeNewPassword(
  tx: DbTransaction,
  userId: string,
  passwordHash: string,
  now: Date,
): Promise<Date> {
  const expiresAt = passwordExpiresAt(now);
  await setUserPassword(tx, userId, {
    passwordHash,
    status: 'active',
    passwordExpiresAt: expiresAt,
  });
  await recordPasswordHash(tx, userId, passwordHash, PASSWORD_HISTORY_SIZE, now);
  return expiresAt;
}

/** The token's user must be in the state the flow expects, or the token is as good as unknown. */
function assertState(
  user: CredentialsTarget | undefined,
  status: CredentialsTarget['status'],
): asserts user is CredentialsTarget {
  if (!user || user.status !== status || user.deletedAt !== null) throw invalidToken();
}

export interface AcceptInviteInput extends SessionMeta {
  token: string;
  /** Checked here against the shared password rule. */
  password: string;
  /** The session the browser already carried, if any: replaced by the new one. */
  previousSessionId: string | null;
}

/**
 * Invite acceptance (M3-D6): the invited user sets a password, becomes active and is logged in.
 * Any failure rolls everything back, the token included, so a refused request changes nothing.
 */
export async function acceptInvite(
  db: Db,
  input: AcceptInviteInput,
  now: Date = new Date(),
): Promise<{ session: CreatedSession; user: CurrentUser }> {
  assertPasswordRule(input.password);
  // Hashed before the transaction, so the user's row is locked only briefly and every request,
  // valid token or not, costs the same.
  const passwordHash = await hashPassword(input.password);

  return db.transaction(async (tx) => {
    const userId = await consumeUserToken(tx, input.token, 'invite', now);
    const user = await lockUser(tx, userId);
    assertState(user, 'invited');
    assertNotEmail(input.password, user.email);

    // An invited user has never had a password, so there is nothing to compare with yet.
    await storeNewPassword(tx, userId, passwordHash, now);
    if (input.previousSessionId !== null) await revokeSession(tx, input.previousSessionId, now);
    const session = await createSession(
      tx,
      userId,
      { ip: input.ip, userAgent: input.userAgent },
      now,
    );
    await updateLastLogin(tx, userId, now);
    const profile = await findUserProfile(tx, userId);
    if (!profile) throw invalidToken();
    const roles = await findStoredRoles(tx, userId);
    return {
      session,
      user: {
        ...profile,
        roles,
        derived: await loadDerived(tx, profile.personId),
        // The password was set a moment ago, with a fresh expiry date.
        passwordExpired: false,
      },
    };
  });
}

/**
 * "Esqueci minha senha" (M3-D8). The route answers 204 whatever happens here: an active user gets
 * a reset email, an invited user a fresh invite, an unknown or inactive email nothing. The email
 * is queued in the same transaction as its token and its payload holds only the token (M3-D12).
 */
export async function requestPasswordReset(
  db: Db,
  email: string,
  now: Date = new Date(),
): Promise<void> {
  await db.transaction(async (tx) => {
    const candidate = await findLoginCandidate(tx, email);
    if (!candidate) return;
    if (candidate.status === 'active') {
      const token = await createUserToken(tx, candidate.id, 'password_reset', now);
      await queueEmail(tx, { to: email, template: 'password_reset', payload: { token } });
    } else if (candidate.status === 'invited') {
      const token = await createUserToken(tx, candidate.id, 'invite', now);
      await queueEmail(tx, { to: email, template: 'invite', payload: { token } });
    }
  });
}

export interface ResetPasswordInput {
  token: string;
  /** Checked here against the shared password rule. */
  password: string;
}

/**
 * Password reset: sets the new password and ends every session of the user (M3-D2), so whoever
 * held an old session is logged out. Returns the user's id. A refused request changes nothing.
 */
export async function resetPassword(
  db: Db,
  input: ResetPasswordInput,
  now: Date = new Date(),
): Promise<string> {
  assertPasswordRule(input.password);
  const passwordHash = await hashPassword(input.password);

  return db.transaction(async (tx) => {
    const userId = await consumeUserToken(tx, input.token, 'password_reset', now);
    const user = await lockUser(tx, userId);
    assertState(user, 'active');
    assertNotEmail(input.password, user.email);
    await assertNotReused(tx, user, input.password);

    await storeNewPassword(tx, userId, passwordHash, now);
    await revokeUserSessions(tx, userId, undefined, now);
    return userId;
  });
}

export interface ChangePasswordInput {
  currentPassword: string;
  /** Checked here against the shared password rule. */
  newPassword: string;
  ip: string | null;
}

/**
 * "Alterar senha" while logged in (DEV-338). The new password follows the same rules as invite
 * and reset and may not be one of the last `PASSWORD_HISTORY_SIZE`. A wrong current password costs
 * one argon2 verify and answers exactly like a wrong login password. On success every other
 * session of the user ends, the current one stays, and `user.password_change` is audited with the
 * expiry dates only. A refused request changes nothing.
 */
export async function changePassword(
  db: Db,
  actor: Actor,
  currentSessionId: string,
  input: ChangePasswordInput,
  now: Date = new Date(),
): Promise<{ passwordExpiresAt: Date }> {
  // Always the actor's own password: the owner checked is the actor themselves.
  if (!can(actor, 'passwords.change', { userId: actor.userId })) throw notFound();
  assertPasswordRule(input.newPassword);

  const stored = await findPasswordState(db, actor.userId);
  if (!(await verifyPassword(stored?.passwordHash, input.currentPassword))) {
    throw invalidCredentials();
  }
  // Hashed before the transaction, like invite and reset, so the row is locked only briefly.
  const passwordHash = await hashPassword(input.newPassword);

  return db.transaction(async (tx) => {
    const user = await lockUser(tx, actor.userId);
    // A password changed by another request since the check above is no longer the one proven.
    if (
      !user ||
      user.status !== 'active' ||
      user.deletedAt !== null ||
      user.passwordHash !== stored?.passwordHash
    ) {
      throw invalidCredentials();
    }
    assertNotEmail(input.newPassword, user.email);
    await assertNotReused(tx, user, input.newPassword);

    const expiresAt = await storeNewPassword(tx, user.id, passwordHash, now);
    await revokeUserSessions(tx, user.id, currentSessionId, now);
    await recordAudit(tx, {
      actor,
      action: 'user.password_change',
      entity: 'user',
      entityId: user.id,
      before: { passwordExpiresAt: stored.passwordExpiresAt?.toISOString() ?? null },
      after: { passwordExpiresAt: expiresAt.toISOString() },
      ip: input.ip,
    });
    return { passwordExpiresAt: expiresAt };
  });
}
