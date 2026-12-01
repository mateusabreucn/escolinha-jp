import { can, isMinorOn, type Actor } from '@escolinha/shared';
import type { z } from 'zod';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import { localDay } from '../enrollments/enrollments.service.js';
import {
  contactEmailConflict,
  invitePersonByContactEmail,
  isUniqueViolation,
  loginStatusesOf,
  type PersonInviteResult,
} from '../users/users.service.js';
import {
  clearPrimaryGuardian,
  countGuardians,
  deleteGuardian,
  findGuardian,
  findPersonByCpf,
  insertGuardian,
  insertGuardianPerson,
  listGuardians as listGuardianRows,
  lockPerson,
  updateGuardian,
  updatePerson,
  type GuardianRow,
} from './athletes.repository.js';
import type {
  guardianLinkResultSchema,
  guardianListResponseSchema,
  guardianSchema,
  LinkGuardianBody,
  UpdateGuardianBody,
} from './athletes.schemas.js';
import {
  authorized,
  authorizedForUpdate,
  GUARDIAN_ENTITY,
  readsFullRecord,
  type AthletesDeps,
  type RequestMeta,
} from './athletes.service.js';

type Guardian = z.input<typeof guardianSchema>;

// Refusals, each with its own code (M3-D15) and a pt-BR message the panel shows as is.
const guardianNotFound = () =>
  notFound('guardian_not_found', 'Esta pessoa não é responsável por este atleta.');
const selfGuardian = () =>
  new HttpError(400, 'self_guardian', 'O atleta não pode ser responsável por si mesmo.');
const alreadyLinked = () =>
  new HttpError(409, 'already_linked', 'Esta pessoa já é responsável por este atleta.');
const lastGuardian = () =>
  new HttpError(
    409,
    'last_guardian',
    'Atleta menor de idade precisa de pelo menos um responsável. Vincule outro responsável antes de remover este.',
  );
const athleteMinor = () =>
  new HttpError(
    409,
    'athlete_minor',
    'Atleta menor de idade não recebe convite próprio. Convide um responsável.',
  );
const linkConflict = () =>
  new HttpError(
    409,
    'link_conflict',
    'Os dados mudaram enquanto você salvava. Atualize a página e tente de novo.',
  );

/** The fields of a link the audit records; `guardianPersonId` says which guardian it is. */
const KEY_FIELDS = ['guardianPersonId'] as const;

/**
 * Writes are staff only (`guardians.manage`, `guardians.invite`, `athletes.invite`), so whoever
 * else asks gets 403 before anything is read: the same answer for every athlete id, existing or
 * not, so it reveals nothing. The service then loads the athlete and checks `can()` again on it.
 */
function staffOnly(
  actor: Actor,
  action: 'guardians.manage' | 'guardians.invite' | 'athletes.invite',
  id: string,
): void {
  if (!can(actor, action, { athleteId: id })) throw forbidden();
}

/** No stored birth date cannot prove an adult, so it counts as a minor (as M4-D23). */
function isMinor(birthDate: string | null, today: string): boolean {
  return birthDate === null || isMinorOn(birthDate, today);
}

async function withLogins(db: DbExecutor, rows: GuardianRow[]): Promise<Guardian[]> {
  const logins = await loginStatusesOf(
    db,
    rows.map((row) => row.personId),
  );
  return rows.map((row) => ({ ...row, loginStatus: logins.get(row.personId) ?? 'none' }));
}

async function guardianOf(db: DbExecutor, athleteId: string, personId: string): Promise<Guardian> {
  const row = await findGuardian(db, athleteId, personId);
  if (!row) throw guardianNotFound();
  const [guardian] = await withLogins(db, [row]);
  return guardian!;
}

/**
 * Clears the athlete's primary guardian, other than `personId`, and audits each one cleared as
 * `guardian.update`. Callers hold the athlete's row lock, so two "set primary" requests run one
 * after the other and exactly one primary remains.
 */
async function clearOtherPrimary(
  tx: DbTransaction,
  actor: Actor,
  athleteId: string,
  personId: string,
  meta: RequestMeta,
): Promise<void> {
  for (const cleared of await clearPrimaryGuardian(tx, athleteId, personId)) {
    await recordAudit(tx, {
      actor,
      action: 'guardian.update',
      entity: GUARDIAN_ENTITY,
      entityId: athleteId,
      before: { guardianPersonId: cleared, isPrimary: true },
      after: { guardianPersonId: cleared, isPrimary: false },
      ip: meta.ip,
      keyFields: KEY_FIELDS,
    });
  }
}

/** A unique violation here is a concurrent write of the same CPF or link: ask to try again. */
async function withLinkConflict<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isUniqueViolation(error)) throw linkConflict();
    throw error;
  }
}

/**
 * `GET /athletes/:id/guardians`: staff, the athlete themself and linked guardians get the full
 * list; a coach on a coached athlete gets names, relationships and phones only (M5-D1), built
 * field by field, with no login lookup. 404 to anyone else.
 */
export async function listAthleteGuardians(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
): Promise<z.input<typeof guardianListResponseSchema>> {
  const { athlete } = await authorized(deps.db, actor, id, 'guardians.read', 'guardians.read');
  const rows = await listGuardianRows(deps.db, athlete.id);
  if (!readsFullRecord(actor, athlete.id)) {
    return {
      view: 'coach',
      guardians: rows.map((row) => ({
        personId: row.personId,
        fullName: row.fullName,
        relationship: row.relationship,
        phone: row.phone,
      })),
    };
  }
  return { view: 'full', guardians: await withLogins(deps.db, rows) };
}

/**
 * `POST /athletes/:id/guardians` (M4-D8, M4-D16). The guardian is matched by CPF: an existing
 * person is linked as stored, never overwritten; otherwise a person is created from the body
 * (`person.create`). The athlete's own person answers 400 `self_guardian`; a person already
 * linked 409 `already_linked`. `isPrimary` clears the current primary in the same transaction.
 */
export async function linkGuardian(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
  body: LinkGuardianBody,
  meta: RequestMeta,
): Promise<z.input<typeof guardianLinkResultSchema>> {
  staffOnly(actor, 'guardians.manage', id);
  const { athleteId, personId, match } = await withLinkConflict(() =>
    deps.db.transaction(async (tx) => {
      const { athlete, person } = await authorizedForUpdate(
        tx,
        actor,
        id,
        'guardians.manage',
        'guardians.read',
      );
      const existing = await findPersonByCpf(tx, body.cpf);
      if (existing?.id === person.id) throw selfGuardian();
      if (existing && (await findGuardian(tx, athlete.id, existing.id))) throw alreadyLinked();

      let guardianPersonId: string;
      if (existing) {
        guardianPersonId = existing.id;
      } else {
        guardianPersonId = await insertGuardianPerson(tx, {
          fullName: body.fullName,
          cpf: body.cpf,
          phone: body.phone ?? null,
          contactEmail: body.contactEmail ?? null,
        });
        await recordAudit(tx, {
          actor,
          action: 'person.create',
          entity: 'person',
          entityId: guardianPersonId,
          after: { fullName: body.fullName },
          ip: meta.ip,
        });
      }

      if (body.isPrimary) await clearOtherPrimary(tx, actor, athlete.id, guardianPersonId, meta);
      await insertGuardian(tx, {
        athleteId: athlete.id,
        guardianPersonId,
        relationship: body.relationship,
        isPrimary: body.isPrimary,
      });
      await recordAudit(tx, {
        actor,
        action: 'guardian.link',
        entity: GUARDIAN_ENTITY,
        entityId: athlete.id,
        after: {
          guardianPersonId,
          relationship: body.relationship,
          isPrimary: body.isPrimary,
        },
        ip: meta.ip,
      });
      return {
        athleteId: athlete.id,
        personId: guardianPersonId,
        match: existing ? ('existing' as const) : ('new' as const),
      };
    }),
  );
  return { match, guardian: await guardianOf(deps.db, athleteId, personId) };
}

/**
 * `PATCH /athletes/:id/guardians/:personId`: the relationship and the primary flag, and the
 * guardian's contact email and phone (M4-D26). Setting a new primary clears the old one in the
 * same transaction; unsetting it leaves no one primary. The link is audited as `guardian.update`
 * and the person as `person.update`, each only when a value changed. The contact data belongs
 * to the person, so it changes for every athlete they are linked to; a login email never does.
 */
export async function updateAthleteGuardian(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
  personId: string,
  body: UpdateGuardianBody,
  meta: RequestMeta,
): Promise<Guardian> {
  staffOnly(actor, 'guardians.manage', id);
  const athleteId = await withLinkConflict(() =>
    deps.db.transaction(async (tx) => {
      const { athlete } = await authorizedForUpdate(
        tx,
        actor,
        id,
        'guardians.manage',
        'guardians.read',
      );
      const link = await findGuardian(tx, athlete.id, personId);
      if (!link) throw guardianNotFound();

      const changes: Pick<UpdateGuardianBody, 'relationship' | 'isPrimary'> = {};
      if (body.relationship !== undefined && body.relationship !== link.relationship) {
        changes.relationship = body.relationship;
      }
      if (body.isPrimary !== undefined && body.isPrimary !== link.isPrimary) {
        changes.isPrimary = body.isPrimary;
      }

      // The person row is locked, so a concurrent invite sees either the old or the new email.
      const person = await lockPerson(tx, personId);
      if (!person) throw guardianNotFound();
      const contact: { contactEmail?: string | null; phone?: string } = {};
      const contactBefore: Record<string, unknown> = {};
      const contactAfter: Record<string, unknown> = {};
      if (body.contactEmail !== undefined && body.contactEmail !== link.contactEmail) {
        contact.contactEmail = body.contactEmail;
        contactBefore.contactEmail = link.contactEmail;
        contactAfter.contactEmail = body.contactEmail;
      }
      if (body.phone !== undefined && body.phone !== link.phone) {
        contact.phone = body.phone;
        contactBefore.phone = link.phone;
        contactAfter.phone = body.phone;
      }
      if (Object.keys(contact).length > 0) {
        await updatePerson(tx, personId, contact);
        await recordAudit(tx, {
          actor,
          action: 'person.update',
          entity: 'person',
          entityId: personId,
          before: contactBefore,
          after: contactAfter,
          ip: meta.ip,
        });
      }

      if (Object.keys(changes).length === 0) return athlete.id;

      if (changes.isPrimary) await clearOtherPrimary(tx, actor, athlete.id, personId, meta);
      await updateGuardian(tx, athlete.id, personId, changes);
      await recordAudit(tx, {
        actor,
        action: 'guardian.update',
        entity: GUARDIAN_ENTITY,
        entityId: athlete.id,
        before: {
          guardianPersonId: personId,
          relationship: link.relationship,
          isPrimary: link.isPrimary,
        },
        after: {
          guardianPersonId: personId,
          relationship: changes.relationship ?? link.relationship,
          isPrimary: changes.isPrimary ?? link.isPrimary,
        },
        ip: meta.ip,
        keyFields: KEY_FIELDS,
      });
      return athlete.id;
    }),
  );
  return guardianOf(deps.db, athleteId, personId);
}

/**
 * `DELETE /athletes/:id/guardians/:personId`. A minor today (M4-D10; no stored birth date counts
 * as a minor) keeps at least one guardian: 409 `last_guardian`. The athlete's row lock makes two
 * concurrent unlinks count one after the other. Removing the primary leaves no one primary;
 * management picks the next one. The person and their login stay.
 */
export async function unlinkGuardian(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
  personId: string,
  meta: RequestMeta,
): Promise<void> {
  staffOnly(actor, 'guardians.manage', id);
  const today = localDay(deps.now());
  await deps.db.transaction(async (tx) => {
    const { athlete, person } = await authorizedForUpdate(
      tx,
      actor,
      id,
      'guardians.manage',
      'guardians.read',
    );
    const link = await findGuardian(tx, athlete.id, personId);
    if (!link) throw guardianNotFound();
    if (isMinor(person.birthDate, today) && (await countGuardians(tx, athlete.id)) <= 1) {
      throw lastGuardian();
    }
    await deleteGuardian(tx, athlete.id, personId);
    await recordAudit(tx, {
      actor,
      action: 'guardian.unlink',
      entity: GUARDIAN_ENTITY,
      entityId: athlete.id,
      before: {
        guardianPersonId: personId,
        relationship: link.relationship,
        isPrimary: link.isPrimary,
      },
      ip: meta.ip,
    });
  });
}

/** Invites `personId` in a transaction holding the person's row lock (see the users service). */
async function inviteLocked(
  tx: DbTransaction,
  actor: Actor,
  personId: string,
  meta: RequestMeta,
): Promise<PersonInviteResult> {
  const person = await lockPerson(tx, personId);
  // The caller found the person through a link or the athlete row; it cannot be gone.
  if (!person) throw guardianNotFound();
  return invitePersonByContactEmail(tx, person, actor, meta);
}

/** A unique violation on `users.email`: another person took the email at the same time. */
async function withEmailConflict<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isUniqueViolation(error)) throw contactEmailConflict();
    throw error;
  }
}

/**
 * `POST /athletes/:id/guardians/:personId/invite` (M4-D9, M4-D22): a login invite to a linked
 * guardian's stored contact email, or the invite again when they are already invited.
 */
export async function inviteGuardian(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
  personId: string,
  meta: RequestMeta,
): Promise<PersonInviteResult> {
  staffOnly(actor, 'guardians.invite', id);
  return withEmailConflict(() =>
    deps.db.transaction(async (tx) => {
      const { athlete } = await authorized(tx, actor, id, 'guardians.invite', 'guardians.read');
      if (!(await findGuardian(tx, athlete.id, personId))) throw guardianNotFound();
      return inviteLocked(tx, actor, personId, meta);
    }),
  );
}

/**
 * `POST /athletes/:id/invite` (M4-D24): the athlete's own login invite, to their stored contact
 * email, when the approval could not send it (`email_unverified`, M4-D22). An adult today only: a
 * minor (or no stored birth date) answers 409 `athlete_minor`. The rules are the guardian
 * invite's.
 */
export async function inviteAthlete(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<PersonInviteResult> {
  staffOnly(actor, 'athletes.invite', id);
  const today = localDay(deps.now());
  return withEmailConflict(() =>
    deps.db.transaction(async (tx) => {
      const { person } = await authorizedForUpdate(tx, actor, id, 'athletes.invite');
      if (isMinor(person.birthDate, today)) throw athleteMinor();
      return inviteLocked(tx, actor, person.id, meta);
    }),
  );
}
