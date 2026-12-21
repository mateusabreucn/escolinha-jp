import { can, STORED_ROLES, type Actor, type StoredRole } from '@escolinha/shared';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import { recordAudit, type AuditActor } from '../audit/audit.service.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import { revokeUserSessions } from '../auth/auth.service.js';
import { createUserToken, expireUserTokens } from '../auth/user-tokens.service.js';
import { queueEmail } from '../email/email.service.js';
import {
  anyUserHoldsAdmin,
  countActiveAdminsExcept,
  deleteRoles,
  emailInUse,
  ensureCoachProfile,
  insertPersonAndUser,
  insertRoles,
  insertUser,
  isUniqueViolation,
  listUsers as listUserRecords,
  loginEmailsOfPeople,
  loginOwnersOfEmails,
  loginStatusesOfPeople,
  lockAdminChanges,
  lockLoginOfPerson,
  lockUserRecord,
  updatePersonName,
  updateUserEmail,
  updateUserStatus,
  type UserRecord,
  type UserStatus,
} from './users.repository.js';

/** What the routes pass about the request: the client IP for the audit entry. */
export interface RequestMeta {
  ip: string | null;
}

// Refusals, each with its own code (M3-D15) and a pt-BR message the panel shows as is.
const userNotFound = () => notFound('not_found', 'Usuário não encontrado.');
const emailTaken = () => new HttpError(409, 'email_taken', 'Já existe um usuário com este e-mail.');
const emailNotEditable = () =>
  new HttpError(
    409,
    'email_not_editable',
    'O e-mail de login só pode ser corrigido enquanto o convite estiver pendente.',
  );
const notInvited = () =>
  new HttpError(
    409,
    'not_invited',
    'Só é possível reenviar o convite para quem ainda não ativou a conta.',
  );
const cannotDeactivateSelf = () =>
  new HttpError(409, 'cannot_deactivate_self', 'Você não pode desativar a sua própria conta.');
const cannotRemoveOwnAdmin = () =>
  new HttpError(
    409,
    'cannot_remove_own_admin',
    'Você não pode remover o seu próprio papel de administrador.',
  );
const lastAdmin = () =>
  new HttpError(
    409,
    'last_admin',
    'É preciso manter pelo menos um administrador ativo. Promova outra pessoa antes.',
  );

export interface UserSummary {
  id: string;
  personId: string;
  fullName: string;
  email: string;
  status: UserStatus;
  roles: StoredRole[];
  createdAt: string;
  lastLoginAt: string | null;
}

function toSummary(user: UserRecord): UserSummary {
  return {
    id: user.id,
    personId: user.personId,
    fullName: user.fullName,
    email: user.email,
    status: user.status,
    roles: user.roles,
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
  };
}

/** In STORED_ROLES order, so audit entries and responses are stable. */
const inRoleOrder = (roles: Iterable<StoredRole>) => {
  const set = new Set(roles);
  return STORED_ROLES.filter((role) => set.has(role));
};

async function lockTarget(tx: DbTransaction, userId: string): Promise<UserRecord> {
  const user = await lockUserRecord(tx, userId);
  if (!user) throw userNotFound();
  return user;
}

/** Re-reads the user inside the transaction, after a change, for the response. */
async function reload(tx: DbTransaction, userId: string): Promise<UserSummary> {
  return toSummary(await lockTarget(tx, userId));
}

/** Runs a transaction; a unique violation on the email (a concurrent invite) becomes 409. */
async function withEmailConflict<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isUniqueViolation(error)) throw emailTaken();
    throw error;
  }
}

/**
 * Stores newly granted roles. Every path that grants a role goes through here, so a `coach`
 * grant always gets its `coaches` row in the same transaction (M5-D4, D21).
 */
export async function grantRoles(
  tx: DbTransaction,
  userId: string,
  roles: readonly StoredRole[],
  grantedBy: string | null,
): Promise<void> {
  await insertRoles(tx, userId, roles, grantedBy);
  if (roles.includes('coach')) await ensureCoachProfile(tx, userId);
}

/** The invite email: a fresh token (ending older ones) queued in the same transaction (M3-D12). */
async function sendInvite(tx: DbTransaction, userId: string, email: string): Promise<void> {
  const token = await createUserToken(tx, userId, 'invite');
  await queueEmail(tx, { to: email, template: 'invite', payload: { token } });
}

interface NewInvitedUser {
  fullName: string;
  email: string;
  roles: readonly StoredRole[];
}

/**
 * Person + invited user + roles + invite email, with `user.invite` and one `role.grant` per role.
 * Shared by `POST /users` and the bootstrap seed (actor null).
 */
async function createInvitedUser(
  tx: DbTransaction,
  input: NewInvitedUser,
  actor: AuditActor,
  meta: RequestMeta,
): Promise<string> {
  if (await emailInUse(tx, input.email)) throw emailTaken();
  const { userId } = await insertPersonAndUser(tx, input);
  const roles = inRoleOrder(input.roles);
  await grantRoles(tx, userId, roles, actor?.userId ?? null);
  await sendInvite(tx, userId, input.email);

  const audit = { actor, entity: 'user', entityId: userId, ip: meta.ip };
  await recordAudit(tx, {
    ...audit,
    action: 'user.invite',
    after: { email: input.email, fullName: input.fullName },
  });
  for (const role of roles) {
    await recordAudit(tx, { ...audit, action: 'role.grant', after: { role } });
  }
  return userId;
}

/** What the enrollment approval needs to know about logins before it invites anyone (M4-D9). */
export interface LoginFacts {
  /** Login email of each given person who has a login. */
  emailByPerson: Map<string, string>;
  /** Owner (person id) of each given email that is already a login. */
  personByEmail: Map<string, string>;
}

export async function loginFacts(
  db: DbExecutor,
  personIds: string[],
  emails: string[],
): Promise<LoginFacts> {
  return {
    emailByPerson: await loginEmailsOfPeople(db, personIds),
    personByEmail: await loginOwnersOfEmails(db, emails),
  };
}

/**
 * An invited login (no stored roles: access is derived, M4-D9) for a person who already exists,
 * with the invite email and `user.invite`, in the caller's transaction. The caller has checked
 * its own permission and that neither the person nor the email has a login; a concurrent insert
 * still fails on the unique indexes and rolls the caller back.
 */
export async function invitePersonLogin(
  tx: DbTransaction,
  input: { personId: string; email: string; fullName: string },
  actor: AuditActor,
  meta: RequestMeta,
): Promise<string> {
  const userId = await insertUser(tx, { personId: input.personId, email: input.email });
  await sendInvite(tx, userId, input.email);
  await recordAudit(tx, {
    actor,
    action: 'user.invite',
    entity: 'user',
    entityId: userId,
    after: { email: input.email, fullName: input.fullName },
    ip: meta.ip,
  });
  return userId;
}

const hasLogin = () =>
  new HttpError(409, 'has_login', 'Esta pessoa já tem acesso ao sistema. Não é preciso convidar.');
const noContactEmail = () =>
  new HttpError(
    409,
    'no_contact_email',
    'Esta pessoa não tem e-mail de contato cadastrado. Cadastre um e-mail antes de enviar o convite.',
  );
const contactEmailConflict = () =>
  new HttpError(
    409,
    'email_conflict',
    'Este e-mail já é usado no login de outra pessoa. Corrija o e-mail de contato antes de enviar o convite.',
  );

/** The login of each given person who has one; a deleted login counts as `inactive`. */
export async function loginStatusesOf(
  db: DbExecutor,
  personIds: string[],
): Promise<Map<string, UserStatus>> {
  return loginStatusesOfPeople(db, personIds);
}

/** What `invitePersonByContactEmail` did: a new invited login, or the invite sent again. */
export interface PersonInviteResult {
  loginStatus: 'invited';
  /** The login email the invite went to. */
  email: string;
  resent: boolean;
}

/**
 * Invites an existing person to log in (M4-D9) with their **stored** contact email, never an
 * email typed now (M4-D22), in the caller's transaction. The caller has checked its permission
 * and locked the person's row, so two invites of one person run one after the other.
 *
 * - An invited login gets a fresh invite (older links end) and `user.invite`. When the stored
 *   contact email differs from the login email, the login email is first changed to it
 *   (`user.update`, M4-D27); an email that is another login's is 409 `email_conflict`.
 * - An active, inactive or deleted login: 409 `has_login`.
 * - No contact email: 409 `no_contact_email`.
 * - The email is already another person's login: 409 `email_conflict`.
 * - Otherwise an invited user (no stored roles: access is derived), the invite email and
 *   `user.invite`. A concurrent insert of the same email still fails on the unique index.
 */
export async function invitePersonByContactEmail(
  tx: DbTransaction,
  person: { id: string; fullName: string; contactEmail: string | null },
  actor: AuditActor,
  meta: RequestMeta,
): Promise<PersonInviteResult> {
  const login = await lockLoginOfPerson(tx, person.id);
  if (login) {
    if (login.deleted || login.status !== 'invited') throw hasLogin();
    // A typo in an invite not yet accepted (M4-D27): the contact email becomes the login email.
    const contact = person.contactEmail?.trim().toLowerCase() ?? '';
    const email = contact !== '' ? contact : login.email;
    if (email !== login.email) {
      if (await emailInUse(tx, email)) throw contactEmailConflict();
      await updateUserEmail(tx, login.id, email);
      await recordAudit(tx, {
        actor,
        action: 'user.update',
        entity: 'user',
        entityId: login.id,
        before: { email: login.email },
        after: { email },
        ip: meta.ip,
      });
    }
    await sendInvite(tx, login.id, email);
    await recordAudit(tx, {
      actor,
      action: 'user.invite',
      entity: 'user',
      entityId: login.id,
      after: { email },
      ip: meta.ip,
    });
    return { loginStatus: 'invited', email, resent: true };
  }
  const email = person.contactEmail?.trim().toLowerCase() ?? '';
  if (email === '') throw noContactEmail();
  if (await emailInUse(tx, email)) throw contactEmailConflict();
  await invitePersonLogin(
    tx,
    { personId: person.id, email, fullName: person.fullName },
    actor,
    meta,
  );
  return { loginStatus: 'invited', email, resent: false };
}

/** The 409 a unique violation on `users.email` means for `invitePersonByContactEmail`. */
export { contactEmailConflict };

export { isUniqueViolation };

export interface ListUsersQuery {
  page: number;
  pageSize: number;
  search?: string | undefined;
  role?: StoredRole | undefined;
  status?: UserStatus | undefined;
}

export async function listUsers(db: Db, actor: Actor, query: ListUsersQuery) {
  if (!can(actor, 'users.list')) throw forbidden();
  const { rows, total } = await listUserRecords(db, {
    search: query.search === '' ? undefined : query.search,
    role: query.role,
    status: query.status,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
  return { users: rows.map(toSummary), page: query.page, pageSize: query.pageSize, total };
}

/** `POST /users`: invites a person by email with the given stored roles. */
export async function inviteUser(
  db: Db,
  actor: Actor,
  input: NewInvitedUser,
  meta: RequestMeta,
): Promise<UserSummary> {
  if (!can(actor, 'users.invite')) throw forbidden();
  for (const role of input.roles) {
    if (!can(actor, 'roles.grant', { role })) throw forbidden();
  }
  return withEmailConflict(() =>
    db.transaction(async (tx) => {
      const userId = await createInvitedUser(tx, input, actor, meta);
      return reload(tx, userId);
    }),
  );
}

export interface UpdateUserInput {
  fullName?: string | undefined;
  email?: string | undefined;
}

/**
 * `PATCH /users/:id`: the full name always; the login email only while the user is invited (a
 * typo fix). A corrected email gets a fresh invite, which ends the token mailed to the wrong
 * address.
 */
export async function updateUser(
  db: Db,
  actor: Actor,
  userId: string,
  input: UpdateUserInput,
  meta: RequestMeta,
): Promise<UserSummary> {
  if (!can(actor, 'users.update')) throw forbidden();
  return withEmailConflict(() =>
    db.transaction(async (tx) => {
      const user = await lockTarget(tx, userId);
      const newEmail = input.email !== undefined && input.email !== user.email ? input.email : null;
      const newName =
        input.fullName !== undefined && input.fullName !== user.fullName ? input.fullName : null;

      if (newEmail !== null) {
        if (user.status !== 'invited') throw emailNotEditable();
        if (await emailInUse(tx, newEmail)) throw emailTaken();
      }
      if (newName !== null) {
        await updatePersonName(tx, user.personId, newName);
        await recordAudit(tx, {
          actor,
          action: 'person.update',
          entity: 'person',
          entityId: user.personId,
          before: { fullName: user.fullName },
          after: { fullName: newName },
          ip: meta.ip,
        });
      }
      if (newEmail !== null) {
        await updateUserEmail(tx, user.id, newEmail);
        await recordAudit(tx, {
          actor,
          action: 'user.update',
          entity: 'user',
          entityId: user.id,
          before: { email: user.email },
          after: { email: newEmail },
          ip: meta.ip,
        });
        await sendInvite(tx, user.id, newEmail);
      }
      return reload(tx, user.id);
    }),
  );
}

/**
 * Refuses a change that would leave no active admin (M3-D13). Call after `lockAdminChanges`, so
 * the count sees every earlier change and two concurrent demotions can't both pass.
 */
async function assertAnotherActiveAdmin(tx: DbTransaction, target: UserRecord): Promise<void> {
  if (target.status !== 'active' || !target.roles.includes('admin')) return;
  if ((await countActiveAdminsExcept(tx, target.id)) === 0) throw lastAdmin();
}

/**
 * `PUT /users/:id/roles`: replaces the stored roles. `can()` is checked once per role granted or
 * revoked, and each one writes its own `role.grant` / `role.revoke` entry.
 */
export async function setUserRoles(
  db: Db,
  actor: Actor,
  userId: string,
  roles: readonly StoredRole[],
  meta: RequestMeta,
): Promise<UserSummary> {
  if (!can(actor, 'users.setRoles')) throw forbidden();
  return db.transaction(async (tx) => {
    await lockAdminChanges(tx);
    const user = await lockTarget(tx, userId);
    const wanted = new Set(roles);
    const current = new Set(user.roles);
    const granted = inRoleOrder(roles).filter((role) => !current.has(role));
    const revoked = user.roles.filter((role) => !wanted.has(role));

    for (const role of granted) {
      if (!can(actor, 'roles.grant', { role })) throw forbidden();
    }
    for (const role of revoked) {
      if (!can(actor, 'roles.revoke', { role })) throw forbidden();
    }
    if (revoked.includes('admin')) {
      if (user.id === actor.userId) throw cannotRemoveOwnAdmin();
      await assertAnotherActiveAdmin(tx, user);
    }

    await deleteRoles(tx, user.id, revoked);
    await grantRoles(tx, user.id, granted, actor.userId);
    const audit = { actor, entity: 'user', entityId: user.id, ip: meta.ip };
    for (const role of granted) {
      await recordAudit(tx, { ...audit, action: 'role.grant', after: { role } });
    }
    for (const role of revoked) {
      await recordAudit(tx, { ...audit, action: 'role.revoke', before: { role } });
    }
    return reload(tx, user.id);
  });
}

/**
 * `POST /users/:id/deactivate`: the user can no longer log in. Ends all their sessions (M3-D2)
 * and their unused invite and reset links. Already inactive: answers as is, audits nothing.
 */
export async function deactivateUser(
  db: Db,
  actor: Actor,
  userId: string,
  meta: RequestMeta,
): Promise<UserSummary> {
  if (!can(actor, 'users.deactivate')) throw forbidden();
  return db.transaction(async (tx) => {
    await lockAdminChanges(tx);
    const user = await lockTarget(tx, userId);
    if (user.id === actor.userId) throw cannotDeactivateSelf();
    if (user.status === 'inactive') return toSummary(user);
    await assertAnotherActiveAdmin(tx, user);

    await updateUserStatus(tx, user.id, 'inactive');
    await revokeUserSessions(tx, user.id);
    await expireUserTokens(tx, user.id);
    await recordAudit(tx, {
      actor,
      action: 'user.deactivate',
      entity: 'user',
      entityId: user.id,
      before: { status: user.status },
      after: { status: 'inactive' },
      ip: meta.ip,
    });
    return reload(tx, user.id);
  });
}

/**
 * `POST /users/:id/reactivate`: back to `active`, or to `invited` when the user never set a
 * password (the admin can then resend the invite). A user who is not inactive answers as is.
 */
export async function reactivateUser(
  db: Db,
  actor: Actor,
  userId: string,
  meta: RequestMeta,
): Promise<UserSummary> {
  if (!can(actor, 'users.reactivate')) throw forbidden();
  return db.transaction(async (tx) => {
    const user = await lockTarget(tx, userId);
    if (user.status !== 'inactive') return toSummary(user);
    const status: UserStatus = user.hasPassword ? 'active' : 'invited';

    await updateUserStatus(tx, user.id, status);
    await recordAudit(tx, {
      actor,
      action: 'user.reactivate',
      entity: 'user',
      entityId: user.id,
      before: { status: user.status },
      after: { status },
      ip: meta.ip,
    });
    return reload(tx, user.id);
  });
}

/** `POST /users/:id/invite`: a fresh invite for a user who hasn't accepted yet. */
export async function resendInvite(
  db: Db,
  actor: Actor,
  userId: string,
  meta: RequestMeta,
): Promise<void> {
  if (!can(actor, 'users.invite')) throw forbidden();
  await db.transaction(async (tx) => {
    const user = await lockTarget(tx, userId);
    if (user.status !== 'invited') throw notInvited();
    await sendInvite(tx, user.id, user.email);
    await recordAudit(tx, {
      actor,
      action: 'user.invite',
      entity: 'user',
      entityId: user.id,
      after: { email: user.email },
      ip: meta.ip,
    });
  });
}

export type BootstrapAdminResult = 'invited' | 'admin_exists' | 'email_taken';

/**
 * M3-D11, run by the seed on every deploy: while no user holds `admin`, invites `email` as an
 * admin (a system action: audited with no actor). Otherwise changes nothing, so it is idempotent.
 * An existing account with that email is never promoted.
 */
export async function bootstrapFirstAdmin(
  db: Db,
  input: { email: string; fullName: string },
): Promise<BootstrapAdminResult> {
  return db.transaction(async (tx) => {
    await lockAdminChanges(tx);
    if (await anyUserHoldsAdmin(tx)) return 'admin_exists';
    if (await emailInUse(tx, input.email)) return 'email_taken';
    await createInvitedUser(tx, { ...input, roles: ['admin'] }, null, { ip: null });
    return 'invited';
  });
}
