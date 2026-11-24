import type { Db } from '../../db/client.js';
import { HttpError } from '../../http/errors.js';
import { queueEmail } from '../email/email.service.js';
import {
  findLoginCandidate,
  findStoredRoles,
  findUserProfile,
  lockUser,
  revokeSession,
  setUserPassword,
  updateLastLogin,
  type CredentialsTarget,
} from './auth.repository.js';
import {
  createSession,
  revokeUserSessions,
  type CreatedSession,
  type CurrentUser,
  type SessionMeta,
} from './auth.service.js';
import { hashPassword } from './password.js';
import { passwordMatchesEmail } from './password-rules.js';
import { consumeUserToken, createUserToken, invalidToken } from './user-tokens.service.js';

const weakPassword = () =>
  new HttpError(400, 'weak_password', 'A senha não pode ser igual ao seu e-mail.');

/** The token's user must be in the state the flow expects, or the token is as good as unknown. */
function assertState(
  user: CredentialsTarget | undefined,
  status: CredentialsTarget['status'],
): asserts user is CredentialsTarget {
  if (!user || user.status !== status || user.deletedAt !== null) throw invalidToken();
}

export interface AcceptInviteInput extends SessionMeta {
  token: string;
  /** Already checked against `newPasswordSchema` by the route. */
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
  // Hashed before the transaction, so the user's row is locked only briefly and every request,
  // valid token or not, costs the same.
  const passwordHash = await hashPassword(input.password);

  return db.transaction(async (tx) => {
    const userId = await consumeUserToken(tx, input.token, 'invite', now);
    const user = await lockUser(tx, userId);
    assertState(user, 'invited');
    if (passwordMatchesEmail(input.password, user.email)) throw weakPassword();

    await setUserPassword(tx, userId, { passwordHash, status: 'active' });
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
      user: { ...profile, roles, derived: { athleteIds: [], guardianOfAthleteIds: [] } },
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
  /** Already checked against `newPasswordSchema` by the route. */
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
  const passwordHash = await hashPassword(input.password);

  return db.transaction(async (tx) => {
    const userId = await consumeUserToken(tx, input.token, 'password_reset', now);
    const user = await lockUser(tx, userId);
    assertState(user, 'active');
    if (passwordMatchesEmail(input.password, user.email)) throw weakPassword();

    await setUserPassword(tx, userId, { passwordHash, status: 'active' });
    await revokeUserSessions(tx, userId, undefined, now);
    return userId;
  });
}
