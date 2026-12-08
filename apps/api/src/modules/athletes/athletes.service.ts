import { Readable } from 'node:stream';
import { can, categoryFor, isMinorOn, type Actor } from '@escolinha/shared';
import type { z } from 'zod';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound, rateLimited } from '../../http/errors.js';
import { listSubjectHistory } from '../audit/audit.report.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import { localDay, localYear } from '../../lib/rio-verde-date.js';
import type { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import type { FilesApi } from '../files/files.plugin.js';
import { isUniqueViolation } from '../users/users.service.js';
import {
  activeCategories,
  currentModalities,
  currentModalitiesOf,
  endAthleteModality,
  findAthlete,
  findModality,
  findSocioeconomic,
  findTechnicalLevel,
  hasOpenModality,
  insertAthleteModality,
  insertLevelHistory,
  listAthletes as listAthleteRows,
  lockAthlete,
  setPersonPhoto,
  updateAthlete,
  updatePerson,
  upsertSocioeconomic,
  type AthleteChanges,
  type AthleteRecord,
  type AthleteStatus,
  type CategoryRow,
  type SocioeconomicValues,
} from './athletes.repository.js';
import {
  ATHLETE_FIELDS,
  HEALTH_FIELDS,
  HEALTH_SENSITIVE_FIELDS,
  LOCKED_FIELDS,
  PERSON_FIELDS,
  SOCIOECONOMIC_FIELDS,
  type athleteHealthSchema,
  type athleteHistoryQuerySchema,
  type athleteHistorySchema,
  type athleteListQuerySchema,
  type athleteListResponseSchema,
  type athletePickerQuerySchema,
  type athletePickerSchema,
  type athleteProfileSchema,
  type coachAthleteProfileSchema,
  type athleteSocioeconomicSchema,
  type PutAthleteHealthBody,
  type PutAthleteSocioeconomicBody,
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
  /** Checked uploads (M4-D5): the photo is stored through it, after this module's `can()`. */
  files: Pick<FilesApi, 'storeUpload'>;
  /** Photos being read and stored right now, across every user (MAX_CONCURRENT_PHOTO_UPLOADS). */
  photoSlots: SubmissionSlots;
}

type AthleteProfile = z.input<typeof athleteProfileSchema>;
type CoachAthleteProfile = z.input<typeof coachAthleteProfileSchema>;
type LockedField = (typeof LOCKED_FIELDS)[number];

const athleteNotFound = () => notFound('not_found', 'Atleta não encontrado.');
const photoNotFound = () => notFound('photo_not_found', 'Este atleta ainda não tem foto.');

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
/** Guardian links: one audit entity keyed by the athlete, the guardian named in the changes. */
export const GUARDIAN_ENTITY = 'athlete_guardian';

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

/** The actions that decide whether the caller may know the athlete exists at all. */
type SeeAction =
  | 'athletes.read'
  | 'athleteHealth.read'
  | 'athleteSocioeconomic.read'
  | 'guardians.read'
  | 'documents.read'
  | 'athleteCbat.read';

/** Every athlete-scoped action checked on a loaded athlete, here and in the documents module. */
type AthleteAction =
  | SeeAction
  | 'athletes.update'
  | 'athletes.updatePhoto'
  | 'athletes.manageSport'
  | 'athletes.readHistory'
  | 'athleteHealth.update'
  | 'athleteSocioeconomic.update'
  | 'athleteCbat.update'
  | 'athletes.invite'
  | 'guardians.manage'
  | 'guardians.invite'
  | 'documents.upload';

/**
 * The check on a loaded athlete. Someone who may not `see` it gets 404, as for a missing athlete,
 * so existence never leaks (M4 spec §4.2). Someone who may see it but not do `action` gets 403.
 * A sensitive tier passes its own read action as `see` (M4-D15): who may read the tier, not who
 * may read the profile, decides between 404 and 403 on its routes.
 */
function checked(
  actor: Actor,
  record: AthleteRecord | undefined,
  action: AthleteAction,
  see: SeeAction,
): AthleteRecord {
  const resource = { athleteId: record?.athlete.id ?? '' };
  if (!record || !can(actor, see, resource)) throw athleteNotFound();
  if (!can(actor, action, resource)) throw forbidden();
  return record;
}

/** Loads the athlete for an athlete-scoped action and checks it (see `checked`). */
export async function authorized(
  db: DbExecutor,
  actor: Actor,
  id: string,
  action: AthleteAction,
  see: SeeAction = 'athletes.read',
): Promise<AthleteRecord> {
  return checked(actor, await findAthlete(db, id), action, see);
}

/** As `authorized`, inside a transaction, with the athlete and person rows locked. */
export async function authorizedForUpdate(
  tx: DbTransaction,
  actor: Actor,
  id: string,
  action: AthleteAction,
  see: SeeAction = 'athletes.read',
): Promise<AthleteRecord> {
  return checked(actor, await lockAthlete(tx, id), action, see);
}

/**
 * Whether the caller reads an athlete's whole record (full profile and guardians) or only the
 * coach projection (M5-D1). Among those who may read the athlete at all, staff and family are
 * exactly those who may edit the profile (`athletes.update`); everyone else is a coach on a
 * coached athlete. A coach who is also a linked guardian keeps the full view of their child.
 */
export function readsFullRecord(actor: Actor, athleteId: string): boolean {
  return can(actor, 'athletes.update', { athleteId });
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
    view: 'full',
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

/** The category bounds of a list filter (M4-D14); an unknown category matches nothing. */
function categoryFilter(
  categoryId: string | undefined,
  categories: readonly CategoryRow[],
  referenceYear: number,
) {
  if (categoryId === undefined) return { birthDate: undefined, matchNothing: false };
  // An unknown or inactive category is never anyone's category: the list is empty.
  const category = categories.find((candidate) => candidate.id === categoryId);
  return category
    ? { birthDate: birthDateRange(category, referenceYear), matchNothing: false }
    : { birthDate: undefined, matchNothing: true };
}

/** Current modalities as the list and the picker show them: id and name. */
const modalityRefs = (rows: readonly { id: string; name: string }[] | undefined) =>
  (rows ?? []).map(({ id, name }) => ({ id, name }));

/**
 * `GET /athletes`: the "Atletas" list. Management and admin get every athlete (`view: full`); a
 * coach gets only the athletes they coach (M5-D1), in the coach projection (`view: coach`),
 * searched by name only. Anyone else: 403.
 */
export async function listAthletes(
  deps: AthletesDeps,
  actor: Actor,
  query: z.output<typeof athleteListQuerySchema>,
): Promise<z.input<typeof athleteListResponseSchema>> {
  const full = can(actor, 'athletes.list');
  // `athletes.pick` without `athletes.list` is a coach (M5-D2).
  if (!full && !can(actor, 'athletes.pick')) throw forbidden();
  const referenceYear = localYear(deps.now());
  const categories = await activeCategories(deps.db);
  const { rows, total } = await listAthleteRows(deps.db, {
    search: query.search === '' ? undefined : query.search,
    searchNameOnly: !full,
    status: query.status,
    technicalLevelId: query.technicalLevelId,
    modalityId: query.modalityId,
    ...categoryFilter(query.categoryId, categories, referenceYear),
    // A coach's list never reaches past the athletes they coach, loaded for this request.
    athleteIds: full ? undefined : (actor.derived.coachedAthleteIds ?? []),
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
  const page = { page: query.page, pageSize: query.pageSize, total };
  if (full) {
    return {
      view: 'full',
      athletes: rows.map((row) => ({
        id: row.id,
        registrationNumber: row.registrationNumber,
        fullName: row.fullName,
        birthDate: row.birthDate,
        category: categoryOf(row.birthDate, categories, referenceYear),
        technicalLevel: row.technicalLevel,
        status: row.status,
      })),
      ...page,
    };
  }
  const modalities = await currentModalitiesOf(
    deps.db,
    rows.map((row) => row.id),
  );
  return {
    view: 'coach',
    athletes: rows.map((row) => ({
      id: row.id,
      fullName: row.fullName,
      hasPhoto: row.hasPhoto,
      category: categoryOf(row.birthDate, categories, referenceYear),
      technicalLevel: row.technicalLevel,
      modalities: modalityRefs(modalities.get(row.id)),
      status: row.status,
    })),
    ...page,
  };
}

/** The statuses the picker offers (M5-D9): an inactive athlete is never added to a group. */
const PICKABLE_STATUSES = ['active', 'on_leave'] as const;

/**
 * `GET /athletes/picker` (M5-D2): every active or on-leave athlete, to add to a group, with name,
 * category, level and modalities only; searched by name only. Staff and coaches; 403 otherwise.
 */
export async function pickAthletes(
  deps: AthletesDeps,
  actor: Actor,
  query: z.output<typeof athletePickerQuerySchema>,
): Promise<z.input<typeof athletePickerSchema>> {
  if (!can(actor, 'athletes.pick')) throw forbidden();
  const referenceYear = localYear(deps.now());
  const categories = await activeCategories(deps.db);
  const { rows, total } = await listAthleteRows(deps.db, {
    search: query.search === '' ? undefined : query.search,
    searchNameOnly: true,
    statuses: PICKABLE_STATUSES,
    technicalLevelId: query.technicalLevelId,
    modalityId: query.modalityId,
    ...categoryFilter(query.categoryId, categories, referenceYear),
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
  const modalities = await currentModalitiesOf(
    deps.db,
    rows.map((row) => row.id),
  );
  return {
    athletes: rows.map((row) => ({
      id: row.id,
      fullName: row.fullName,
      category: categoryOf(row.birthDate, categories, referenceYear),
      technicalLevel: row.technicalLevel,
      modalities: modalityRefs(modalities.get(row.id)),
    })),
    page: query.page,
    pageSize: query.pageSize,
    total,
  };
}

// Profile

/**
 * The coach profile (M5-D1), built field by field from the stored rows: it never starts from the
 * full profile, so a field added there does not reach a coach.
 */
async function coachProfileOf(
  deps: AthletesDeps,
  { athlete, person }: AthleteRecord,
): Promise<CoachAthleteProfile> {
  const [categories, modalities, level] = await Promise.all([
    activeCategories(deps.db),
    currentModalities(deps.db, athlete.id),
    athlete.technicalLevelId === null
      ? Promise.resolve(undefined)
      : findTechnicalLevel(deps.db, athlete.technicalLevelId),
  ]);
  return {
    view: 'coach',
    id: athlete.id,
    fullName: person.fullName,
    hasPhoto: person.photoFileId !== null,
    birthDate: person.birthDate,
    sex: person.sex,
    phone: person.phone,
    status: athlete.status,
    category: categoryOf(person.birthDate, categories, localYear(deps.now())),
    technicalLevel: level ? { id: level.id, name: level.name } : null,
    modalities,
  };
}

/**
 * `GET /athletes/:id`: personal and sport data (M4-D15); a coach on a coached athlete gets the
 * coach profile (M5-D1). 404 to anyone who may not read it.
 */
export async function getAthlete(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
): Promise<AthleteProfile | CoachAthleteProfile> {
  const record = await authorized(deps.db, actor, id, 'athletes.read');
  if (!readsFullRecord(actor, record.athlete.id)) return coachProfileOf(deps, record);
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

// Health tier (M4-D15, M4-D19)

type AthleteHealth = z.input<typeof athleteHealthSchema>;

function healthOf(athlete: AthleteRecord['athlete']): AthleteHealth {
  return {
    // Only ever written through BLOOD_TYPES (the enrollment form and this tier's PUT).
    bloodType: athlete.bloodType as AthleteHealth['bloodType'],
    allergies: athlete.allergies,
    medicalNotes: athlete.medicalNotes,
    emergencyContactName: athlete.emergencyContactName,
    emergencyContactPhone: athlete.emergencyContactPhone,
  };
}

/** `GET /athletes/:id/health`: the `athleteHealth.read` policy; 404 to anyone else. */
export async function getAthleteHealth(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
): Promise<AthleteHealth> {
  const { athlete } = await authorized(
    deps.db,
    actor,
    id,
    'athleteHealth.read',
    'athleteHealth.read',
  );
  return healthOf(athlete);
}

/**
 * `PUT /athletes/:id/health`: replaces the tier. Audited as `athlete.health_update` in the same
 * transaction, only when a value changed; blood type, allergies and medical notes by name only
 * (M4-D19).
 */
export async function putAthleteHealth(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
  body: PutAthleteHealthBody,
  meta: RequestMeta,
): Promise<AthleteHealth> {
  return deps.db.transaction(async (tx) => {
    const { athlete } = await authorizedForUpdate(
      tx,
      actor,
      id,
      'athleteHealth.update',
      'athleteHealth.read',
    );
    const change = changedFields(athlete, body, HEALTH_FIELDS);
    if (!change.changed) return healthOf(athlete);
    await updateAthlete(tx, athlete.id, change.values);
    await recordAudit(tx, {
      actor,
      action: 'athlete.health_update',
      entity: ENTITY,
      entityId: athlete.id,
      before: change.before,
      after: change.after,
      ip: meta.ip,
      sensitiveFields: HEALTH_SENSITIVE_FIELDS,
    });
    return healthOf({ ...athlete, ...change.values });
  });
}

// Socioeconomic tier (M4-D15, M4-D17, M4-D19)

type AthleteSocioeconomic = z.input<typeof athleteSocioeconomicSchema>;

/** An athlete with no socioeconomic row yet has every field empty. */
const NO_SOCIOECONOMIC: SocioeconomicValues = {
  familyIncomeRange: null,
  householdSize: null,
  schoolType: null,
  socialProgram: null,
};

/** `GET /athletes/:id/socioeconomic`: the `athleteSocioeconomic.read` policy; never coaches. */
export async function getAthleteSocioeconomic(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
): Promise<AthleteSocioeconomic> {
  const { athlete } = await authorized(
    deps.db,
    actor,
    id,
    'athleteSocioeconomic.read',
    'athleteSocioeconomic.read',
  );
  return (await findSocioeconomic(deps.db, athlete.id)) ?? NO_SOCIOECONOMIC;
}

/**
 * `PUT /athletes/:id/socioeconomic`: replaces the four fields, creating the row if needed; `extra`
 * is untouched (M4-D17). Audited as `athlete.socioeconomic_update`, every field by name only
 * (M4-D19), only when a value changed.
 */
export async function putAthleteSocioeconomic(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
  body: PutAthleteSocioeconomicBody,
  meta: RequestMeta,
): Promise<AthleteSocioeconomic> {
  return deps.db.transaction(async (tx) => {
    // The athlete row lock also serialises writers of its socioeconomic row.
    const { athlete } = await authorizedForUpdate(
      tx,
      actor,
      id,
      'athleteSocioeconomic.update',
      'athleteSocioeconomic.read',
    );
    const current = (await findSocioeconomic(tx, athlete.id)) ?? NO_SOCIOECONOMIC;
    const change = changedFields(current, body, SOCIOECONOMIC_FIELDS);
    if (!change.changed) return current;
    const next = { ...current, ...change.values };
    await upsertSocioeconomic(tx, athlete.id, next);
    await recordAudit(tx, {
      actor,
      action: 'athlete.socioeconomic_update',
      entity: ENTITY,
      entityId: athlete.id,
      before: change.before,
      after: change.after,
      ip: meta.ip,
      sensitiveFields: SOCIOECONOMIC_FIELDS,
    });
    return next;
  });
}

// Photo (M4-D4, M4-D5)

/** A photo read from the request into memory, within the photo limit; its type not yet checked. */
export interface PhotoUpload {
  filename: string;
  bytes: Buffer;
}

/**
 * `PUT /athletes/:id/photo`. The permission is checked before `readPhoto` reads a byte of the
 * body. The photo is then stored through the files module (type from the content, 5 MB, M4-D5)
 * and linked as `people.photo_file_id`, audited as `athlete.photo_update`, in one transaction.
 * The previous file is kept: nothing is deleted in M4.
 */
export async function putAthletePhoto(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
  readPhoto: () => Promise<PhotoUpload>,
  meta: RequestMeta,
): Promise<void> {
  await authorized(deps.db, actor, id, 'athletes.updatePhoto');
  // Taken after the permission check (a 429 never stands in for a 404) and freed whatever
  // happens next: success, refusal, a database error or a client that goes away mid-upload.
  if (!deps.photoSlots.tryAcquire()) throw rateLimited();
  try {
    // Read before the transaction: a slow upload never holds a connection or a row lock.
    const photo = await readPhoto();
    await storePhoto(deps, actor, id, photo, meta);
  } finally {
    deps.photoSlots.release();
  }
}

async function storePhoto(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
  photo: PhotoUpload,
  meta: RequestMeta,
): Promise<void> {
  await deps.db.transaction(async (tx) => {
    const { athlete, person } = await authorizedForUpdate(tx, actor, id, 'athletes.updatePhoto');
    const stored = await deps.files.storeUpload(
      tx,
      { file: Readable.from(photo.bytes), filename: photo.filename },
      { kind: 'athlete_photo', uploadedBy: actor.userId },
    );
    await setPersonPhoto(tx, person.id, stored.id);
    await recordAudit(tx, {
      actor,
      action: 'athlete.photo_update',
      entity: ENTITY,
      entityId: athlete.id,
      before: { photoFileId: person.photoFileId },
      after: { photoFileId: stored.id },
      ip: meta.ip,
    });
  });
}

/**
 * `GET /athletes/:id/photo`: the photo's file id, after the profile check (`athletes.read`; 404
 * to anyone else), or 404 `photo_not_found`. The route streams it (M4-D4).
 */
export async function athletePhotoFileId(
  deps: AthletesDeps,
  actor: Actor,
  id: string,
): Promise<string> {
  const { person } = await authorized(deps.db, actor, id, 'athletes.read');
  if (person.photoFileId === null) throw photoNotFound();
  return person.photoFileId;
}

// History

/**
 * `GET /athletes/:id/history`: the audit entries about the athlete (its row, level, modalities and
 * status, on entity `athlete`), its guardian links (entity `athlete_guardian`) and its person,
 * newest first.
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
      { entity: GUARDIAN_ENTITY, entityId: athlete.id },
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
