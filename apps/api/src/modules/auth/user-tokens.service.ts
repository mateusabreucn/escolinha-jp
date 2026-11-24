import { HttpError } from '../../http/errors.js';
import {
  expireUnusedUserTokens,
  findUserTokenOwner,
  insertUserToken,
  lockUser,
  markUserTokenUsed,
  type DbTransaction,
} from './auth.repository.js';
// Same shape as session tokens (M3-D2): 32 random bytes, base64url, stored as SHA-256 only.
import {
  generateSessionToken as generateUserToken,
  hashSessionToken as hashUserToken,
} from './session-token.js';
import { userTokenExpiresAt, type UserTokenType } from './user-token-expiry.js';

export type { UserTokenType } from './user-token-expiry.js';

/**
 * Every token that can't be used answers the same: unknown, expired, used, replaced, of the other
 * type, or for a user in the wrong state. One code and one message, so the answer reveals nothing.
 */
export const invalidToken = () =>
  new HttpError(400, 'invalid_token', 'Este link é inválido ou já expirou. Solicite um novo.');

/**
 * Issues an invite or password reset token for a user (M3-D6) and returns the raw token, which
 * goes only into the email payload (`queueEmail` in the same transaction). Stores its SHA-256,
 * valid 7 days (invite) or 1 hour (reset), and ends the user's unused tokens of the same type.
 * Takes a transaction: it locks the user's row so two issues can't leave two live tokens.
 */
export async function createUserToken(
  tx: DbTransaction,
  userId: string,
  type: UserTokenType,
  now: Date = new Date(),
): Promise<string> {
  const user = await lockUser(tx, userId);
  if (!user) throw new Error('createUserToken: user not found');
  await expireUnusedUserTokens(tx, userId, type, now);
  const token = generateUserToken();
  await insertUserToken(tx, {
    userId,
    type,
    tokenHash: hashUserToken(token),
    expiresAt: userTokenExpiresAt(type, now),
  });
  return token;
}

/**
 * Ends every unused invite and reset token of a user (deactivation), so a link already mailed
 * can't be used later, not even after the user is reactivated.
 */
export async function expireUserTokens(
  tx: DbTransaction,
  userId: string,
  now: Date = new Date(),
): Promise<void> {
  await expireUnusedUserTokens(tx, userId, 'invite', now);
  await expireUnusedUserTokens(tx, userId, 'password_reset', now);
}

/**
 * Uses up a token of this type and returns its user's id, or throws `invalidToken()`. The user's
 * row stays locked until the transaction ends, so the caller can check the user's state and
 * change it safely; throwing after this rolls the consumption back.
 */
export async function consumeUserToken(
  tx: DbTransaction,
  token: string,
  type: UserTokenType,
  now: Date = new Date(),
): Promise<string> {
  const tokenHash = hashUserToken(token);
  const owner = await findUserTokenOwner(tx, tokenHash, type);
  if (owner === undefined) throw invalidToken();
  // Lock the user before the token row, in the same order as createUserToken.
  await lockUser(tx, owner);
  const userId = await markUserTokenUsed(tx, tokenHash, type, now);
  if (userId === undefined) throw invalidToken();
  return userId;
}
