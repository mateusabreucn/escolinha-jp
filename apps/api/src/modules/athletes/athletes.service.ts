import { can, categoryFor, isMinorOn, type Actor } from '@escolinha/shared';
import type { z } from 'zod';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import { listSubjectHistory } from '../audit/audit.report.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import { localDay, localYear } from '../enrollments/enrollments.service.js';
import { isUniqueViolation } from '../users/users.service.js';
import {
  activeCategories,
  currentModalities,
  endAthleteModality,
  findAthlete,
  findModality,
  findTechnicalLevel,
  hasOpenModality,
  insertAthleteModality,
  insertLevelHistory,
  listAthletes as listAthleteRows,
  lockAthlete,
  updateAthlete,
  updatePerson,
  type AthleteChanges,
  type AthleteRecord,
  type AthleteStatus,
  type CategoryRow,
} from './athletes.repository.js';
import {
  ATHLETE_FIELDS,
  LOCKED_FIELDS,
  PERSON_FIELDS,
  type athleteHistoryQuerySchema,
  type athleteHistorySchema,
  type athleteListQuerySchema,
  type athleteListSchema,
  type athleteProfileSchema,
  type UpdateAthleteBody,
} from './athletes.schemas.js';

/** What the routes pass about the request: the client IP for the audit entry. */
export interface RequestMeta {
  ip: string | null;
}

/** The module's dependencies, passed from `app.ts` through the routes' plugin options. */
export interface AthletesDeps {
  db: Db;
  /** The clock for the category's reference year and the dates written (today in Rio Verde). */
  now: () => Date;
}

type AthleteProfile = z.input<typeof athleteProfileSchema>;
type LockedField = (typeof LOCKED_FIELDS)[number];

const athleteNotFound = () => notFound('not_found', 'Atleta não encontrado.');

const LOCKED_MESSAGES: Record<LockedField, string> = {
  cpf: 'O CPF só pode ser alterado pela gestão.',
  birthDate: 'A data de nascimento só pode ser alterada pela gestão.',
};

const contactEmailLocked = () =>
  forbidden(
    'locked_field',
    'O e-mail de contato só pode ser alterado pelo próprio atleta ou pela gestão.',
  );
const imageConsentLocked = () =>
  forbidden(
    'locked_field',
    'A autorização de uso de imagem de atleta menor de idade só pode ser dada por um responsável ou pela gestão.',
  );

const invalidLevel = () =>
  new HttpError(400, 'invalid_level', 'Nível técnico inválido. Escolha um da lista.');
const invalidModality = () =>
  new HttpError(400, 'invalid_modality', 'Modalidade inválida. Escolha uma da lista.');
const modalityAlreadyActive = () =>
  new HttpError(409, 'modality_already_active', 'O atleta já pratica esta modalidade.');
const modalityNotActive = () =>
  notFound('modality_not_active', 'O atleta não pratica esta modalidade no momento.');
const cpfInUse = () =>
  new HttpError(409, 'cpf_in_use', 'Este CPF já está cadastrado para outra pessoa.');

const ENTITY = 'athlete';

/** The category's `{ id, name }` for a birth date in `referenceYear`, or null. */
function categoryOf(
  birthDate: string | null,
  categories: readonly CategoryRow[],
  referenceYear: number,
): { id: string; name: string } | null {
  if (birthDate === null) return null;
  const category = categoryFor(birthDate, categories, referenceYear);
  return category ? { id: category.id, name: category.name } : null;
}

/**
 * Loads the athlete for an athlete-scoped action. Someone who may not even read it gets 404, as
 * for a missing athlete, so existence never leaks (M4 spec §4.2). Someone who may read it but not
 * do `action` gets 403.
 */
async function authorized(
  db: DbExecutor,
  actor: Actor,
  id: string,
  action: 'athletes.read' | 'athletes.update' | 'athletes.manageSport' | 'athletes.readHistory',
): Promise<AthleteRecord> {
  const record = await findAthlete(db, id);
  const resource = { athleteId: record?.athlete.id ?? '' };
  if (!record || !can(actor, 'athletes.read', resource)) throw athleteNotFound();
  if (!can(actor, action, resource)) throw forbidden();
  return record;
}

/** As `authorized`, inside a transaction, with the athlete and person rows locked. */
async function authorizedForUpdate(
  tx: DbTransaction,
  actor: Actor,
  id: string,
  action: 'athletes.update' | 'athletes.manageSport',
): Promise<AthleteRecord> {
  const record = await lockAthlete(tx, id);
  const resource = { athleteId: record?.athlete.id ?? '' };
  if (!record || !can(actor, 'athletes.read', resource)) throw athleteNotFound();
  if (!can(actor, action, resource)) throw forbidden();
  return record;
}

async function profileOf(deps: AthletesDeps, id: string): Promise<AthleteProfile> {
  const record = await findAthlete(deps.db, id);
  if (!record) throw athleteNotFound();
  const { athlete, person } = record;
  const [categories, modalities, level] = await Promise.all([
    activeCategories(deps.db),
    currentModalities(deps.db, athlete.id),
    athlete.technicalLevelId === null
      ? Promise.resolve(undefined)
      : findTechnicalLevel(deps.db, athlete.technicalLevelId),
  ]);
  return {
    id: athlete.id,
    registrationNumber: athlete.registrationNumber,
    status: athlete.status,
    enrolledAt: athlete.enrolledAt,
    leftAt: athlete.leftAt,
    fullName: person.fullName,
    cpf: person.cpf,
    rg: person.rg,
    birthDate: person.birthDate,
    sex: person.sex,
    phone: person.phone,
    contactEmail: person.contactEmail,
    addressZip: person.addressZip,
    addressStreet: person.addressStreet,
    addressNumber: person.addressNumber,
    addressComplement: person.addressComplement,
    addressDistrict: person.addressDistrict,
    addressCity: person.addressCity,
    addressState: person.addressState,
    schoolName: athlete.schoolName,
    schoolGrade: athlete.schoolGrade,
    shirtSize: athlete.shirtSize,
    shortsSize: athlete.shortsSize,
    shoeSize: athlete.shoeSize,
    emergencyContactName: athlete.emergencyContactName,
    emergencyContactPhone: athlete.emergencyContactPhone,
    imageConsent: athlete.imageConsent,
    category: categoryOf(person.birthDate, categories, localYear(deps.now())),
    technicalLevel: level ? { id: level.id, name: level.name } : null,
    modalities,
  };
}

// List

/** The inclusive birth-date bounds of a category's ages in `referenceYear` (M4-D14). */
function birthDateRange(category: CategoryRow, referenceYear: number) {
  return {
    from: category.ageMax === null ? null : `${referenceYear - category.ageMax}-01-01`,
    to: category.ageMin === null ? null : `${referenceYear - category.ageMin}-12-31`,
  };
}

/** `GET /athletes`: the "Atletas" list, management and admin only. */
export async function listAthletes(
  deps: AthletesDeps,
  actor: Actor,
  query: z.output<typeof athleteListQuerySchema>,
): Promise<z.input<typeof athleteListSchema>> {
  if (!can(actor, 'athletes.list')) throw forbidden();
  const referenceYear = localYear(deps.now());
  const categories = await activeCategories(deps.db);
  // An unknown or inactive category is never anyone's category: the list is empty.
  const category =
    query.categoryId === undefined
      ? undefined
      : categories.find((candidate) => candidate.id === query.categoryId);
  const { rows, total } = await listAthleteRows(deps.db, {
    search: query.search === '' ? undefined : query.search,
    status: query.status,
    technicalLevelId: query.technicalLevelId,
    modalityId: query.modalityId,
    birthDate: category ? birthDateRange(category, referenceYear) : undefined,
    matchNothing: query.categoryId !== undefined && category === undefined,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
  return {
    athletes: rows.map((row) => ({
      ...row,
      category: categoryOf(row.birthDate, categories, referenceYear),
    })),
    page: query.page,
    pageSize: query.pageSize,
    total,
  };
}

// Profile

/** `GET /athletes/:id`: personal and sport data (M4-D15); 404 to anyone who may not read it. */
export async function getAthlete(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
): Promise<AthleteProfile> {
  await authorized(deps.db, actor, id, 'athletes.read');
  return profileOf(deps, id);
}

/**
 * The fields of `body` (among `fields`) whose value differs from the stored `row`: the values to
 * write, and the before/after pair for the audit entry.
 */
function changedFields<Row extends object, Field extends keyof Row & string>(
  row: Row,
  body: Partial<Pick<Row, Field>>,
  fields: readonly Field[],
) {
  const values: Partial<Pick<Row, Field>> = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const field of fields) {
    const value = body[field];
    if (value === undefined || value === row[field]) continue;
    values[field] = value;
    before[field] = row[field] ?? null;
    after[field] = value;
  }
  return { values, before, after, changed: Object.keys(after).length > 0 };
}

/**
 * `PATCH /athletes/:id` (M4-D16, M4-D23). The athlete themself and linked guardians edit
 * personal data, contact, address, school and sizes; `cpf` and `birthDate` only management and
 * admin; `contactEmail` not a guardian; `imageConsent: true` not a minor about themself. Each
 * refusal is 403 `locked_field`, nothing saved. Person and athlete rows change in one transaction, each audited
 * (`person.update`, `athlete.update`) only when a value really changed.
 */
export async function updateAthleteProfile(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
  body: UpdateAthleteBody,
  meta: RequestMeta,
): Promise<AthleteProfile> {
  try {
    await deps.db.transaction(async (tx) => {
      const { athlete, person } = await authorizedForUpdate(tx, actor, id, 'athletes.update');
      const resource = { athleteId: athlete.id };
      const locked = LOCKED_FIELDS.find((field) => body[field] !== undefined);
      if (locked && !can(actor, 'athletes.updateLocked', resource)) {
        throw forbidden('locked_field', LOCKED_MESSAGES[locked]);
      }
      // Sending the field at all counts, even with the stored value or null (M4-D23).
      if (body.contactEmail !== undefined && !can(actor, 'athletes.updateContactEmail', resource)) {
        throw contactEmailLocked();
      }
      if (body.imageConsent === true) {
        // No stored birth date cannot prove an adult, so it counts as a minor.
        const minor =
          person.birthDate === null || isMinorOn(person.birthDate, localDay(deps.now()));
        if (!can(actor, 'athletes.grantImageConsent', { ...resource, minor })) {
          throw imageConsentLocked();
        }
      }

      const personChange = changedFields(person, body, PERSON_FIELDS);
      if (personChange.changed) {
        await updatePerson(tx, person.id, personChange.values);
        await recordAudit(tx, {
          actor,
          action: 'person.update',
          entity: 'person',
          entityId: person.id,
          before: personChange.before,
          after: personChange.after,
          ip: meta.ip,
        });
      }

      const athleteChange = changedFields(athlete, body, ATHLETE_FIELDS);
      if (athleteChange.changed) {
        const changes: AthleteChanges = { ...athleteChange.values };
        // The time of the consent the family gives now; withdrawn, there is none.
        if (changes.imageConsent !== undefined) {
          changes.imageConsentAt = changes.imageConsent ? deps.now() : null;
        }
        await updateAthlete(tx, athlete.id, changes);
        await recordAudit(tx, {
          actor,
          action: 'athlete.update',
          entity: ENTITY,
          entityId: athlete.id,
          before: athleteChange.before,
          after: athleteChange.after,
          ip: meta.ip,
        });
      }
    });
  } catch (error) {
    // `people.cpf` is the only unique column this route writes.
    if (isUniqueViolation(error)) throw cpfInUse();
    throw error;
  }
  return profileOf(deps, id);
}

// Sport data (management and admin)

/** `PUT /athletes/:id/level`: a new active level, with a level history row (M4-D16, D18). */
export async function setAthleteLevel(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
  technicalLevelId: string,
  meta: RequestMeta,
): Promise<AthleteProfile> {
  await deps.db.transaction(async (tx) => {
    const { athlete } = await authorizedForUpdate(tx, actor, id, 'athletes.manageSport');
    const level = await findTechnicalLevel(tx, technicalLevelId);
    if (!level?.active) throw invalidLevel();
    if (athlete.technicalLevelId === level.id) return;
    await updateAthlete(tx, athlete.id, { technicalLevelId: level.id });
    await insertLevelHistory(tx, {
      athleteId: athlete.id,
      technicalLevelId: level.id,
      changedBy: actor.userId,
    });
    await recordAudit(tx, {
      actor,
      action: 'athlete.level_change',
      entity: ENTITY,
      entityId: athlete.id,
      before: { technicalLevelId: athlete.technicalLevelId },
      after: { technicalLevelId: level.id },
      ip: meta.ip,
    });
  });
  return profileOf(deps, id);
}

/** `POST /athletes/:id/modalities`: starts an active modality today; 409 while one is open. */
export async function addAthleteModality(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
  modalityId: string,
  meta: RequestMeta,
): Promise<AthleteProfile> {
  const today = localDay(deps.now());
  try {
    await deps.db.transaction(async (tx) => {
      const { athlete } = await authorizedForUpdate(tx, actor, id, 'athletes.manageSport');
      const modality = await findModality(tx, modalityId);
      if (!modality?.active) throw invalidModality();
      if (await hasOpenModality(tx, athlete.id, modality.id)) throw modalityAlreadyActive();
      await insertAthleteModality(tx, {
        athleteId: athlete.id,
        modalityId: modality.id,
        startedAt: today,
      });
      await recordAudit(tx, {
        actor,
        action: 'athlete.modality_add',
        entity: ENTITY,
        entityId: athlete.id,
        after: { modalityId: modality.id, startedAt: today },
        ip: meta.ip,
      });
    });
  } catch (error) {
    // The partial unique index: one open row per athlete and modality.
    if (isUniqueViolation(error)) throw modalityAlreadyActive();
    throw error;
  }
  return profileOf(deps, id);
}

/** `POST /athletes/:id/modalities/:modalityId/end`: ends the open row today; the row stays. */
export async function endAthleteModalityToday(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
  modalityId: string,
  meta: RequestMeta,
): Promise<AthleteProfile> {
  const today = localDay(deps.now());
  await deps.db.transaction(async (tx) => {
    const { athlete } = await authorizedForUpdate(tx, actor, id, 'athletes.manageSport');
    if (!(await endAthleteModality(tx, athlete.id, modalityId, today))) throw modalityNotActive();
    await recordAudit(tx, {
      actor,
      action: 'athlete.modality_end',
      entity: ENTITY,
      entityId: athlete.id,
      // The mirror of `athlete.modality_add`: the diff keeps only changed fields, so the ended
      // modality appears as its id going to null.
      before: { modalityId, endedAt: null },
      after: { modalityId: null, endedAt: today },
      ip: meta.ip,
    });
  });
  return profileOf(deps, id);
}

/**
 * `PUT /athletes/:id/status`: `inactive` sets `leftAt` to today; any other status clears it.
 * Setting the current status writes nothing.
 */
export async function setAthleteStatus(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
  status: AthleteStatus,
  meta: RequestMeta,
): Promise<AthleteProfile> {
  const today = localDay(deps.now());
  await deps.db.transaction(async (tx) => {
    const { athlete } = await authorizedForUpdate(tx, actor, id, 'athletes.manageSport');
    if (athlete.status === status) return;
    const leftAt = status === 'inactive' ? today : null;
    await updateAthlete(tx, athlete.id, { status, leftAt });
    await recordAudit(tx, {
      actor,
      action: 'athlete.status_change',
      entity: ENTITY,
      entityId: athlete.id,
      before: { status: athlete.status, leftAt: athlete.leftAt },
      after: { status, leftAt },
      ip: meta.ip,
    });
  });
  return profileOf(deps, id);
}

// History

/**
 * `GET /athletes/:id/history`: the audit entries about the athlete (its row, level, modalities,
 * status and guardian links, all recorded on entity `athlete`) and its person, newest first.
 * Sensitive fields come as names only; the client IP is left out.
 */
export async function athleteHistory(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
  query: z.output<typeof athleteHistoryQuerySchema>,
): Promise<z.input<typeof athleteHistorySchema>> {
  const { athlete, person } = await authorized(deps.db, actor, id, 'athletes.readHistory');
  const page = await listSubjectHistory(
    deps.db,
    [
      { entity: ENTITY, entityId: athlete.id },
      { entity: 'person', entityId: person.id },
    ],
    query,
  );
  return {
    entries: page.entries.map((entry) => ({
      id: entry.id,
      createdAt: entry.createdAt,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      actor: entry.actor,
      changes: entry.changes,
    })),
    nextCursor: page.nextCursor,
  };
}
