import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  athleteGuardians,
  athleteLevelHistory,
  athleteModalities,
  athletes,
  athleteSocioeconomic,
  categories,
  modalities,
  people,
  technicalLevels,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

export type AthleteStatus = (typeof athletes.$inferSelect)['status'];
export type PersonRow = typeof people.$inferSelect;
export type AthleteRow = typeof athletes.$inferSelect;

export interface CategoryRow {
  id: string;
  name: string;
  ageMin: number | null;
  ageMax: number | null;
  position: number;
  active: boolean;
}

/** Every active category, for the computed category (M4-D14). */
export async function activeCategories(db: DbExecutor): Promise<CategoryRow[]> {
  return db
    .select({
      id: categories.id,
      name: categories.name,
      ageMin: categories.ageMin,
      ageMax: categories.ageMax,
      position: categories.position,
      active: categories.active,
    })
    .from(categories)
    .where(eq(categories.active, true));
}

/** `%`, `_` and `\` typed in a search match themselves, not as LIKE wildcards. */
function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

// The largest registration number a search compares: beyond it the text cannot be one (int4).
const MAX_REGISTRATION_DIGITS = 9;

function searchCondition(search: string, nameOnly: boolean): SQL | undefined {
  const byName = ilike(people.fullName, containsPattern(search));
  // A coach and the picker search by name only: a CPF or registration number never matches.
  if (nameOnly) return byName;
  const matches: (SQL | undefined)[] = [byName];
  // A CPF typed with punctuation: only digits and separators, at least one digit.
  const digits = search.replace(/\D/g, '');
  if (digits !== '' && /^[\d\s.-]+$/.test(search)) {
    matches.push(sql`${people.cpf} like ${`%${digits}%`}`);
  }
  // A registration number, as shown (`#001`) or typed (`1`).
  const registration = /^#?(\d+)$/.exec(search)?.[1];
  if (registration !== undefined && registration.length <= MAX_REGISTRATION_DIGITS) {
    matches.push(eq(athletes.registrationNumber, Number(registration)));
  }
  return or(...matches);
}

export interface AthleteListFilter {
  search?: string | undefined;
  /** Match the search against the name only (coach list, picker). */
  searchNameOnly?: boolean;
  status?: AthleteStatus | undefined;
  /** Only these statuses (the picker: active and on leave). */
  statuses?: readonly AthleteStatus[] | undefined;
  /** Only these athletes (a coach's coached athletes); an empty list matches nothing. */
  athleteIds?: readonly string[] | undefined;
  technicalLevelId?: string | undefined;
  /** A current modality, or a parent modality through its children. */
  modalityId?: string | undefined;
  /** Inclusive birth-date bounds (`YYYY-MM-DD`) from a category range; `null` = open. */
  birthDate?: { from: string | null; to: string | null } | undefined;
  /** The filter can match nothing (an unknown or inactive category). */
  matchNothing?: boolean;
  limit: number;
  offset: number;
}

export interface AthleteSummaryRow {
  id: string;
  registrationNumber: number;
  fullName: string;
  birthDate: string | null;
  status: AthleteStatus;
  hasPhoto: boolean;
  technicalLevel: { id: string; name: string } | null;
}

export async function listAthletes(
  db: DbExecutor,
  filter: AthleteListFilter,
): Promise<{ rows: AthleteSummaryRow[]; total: number }> {
  const conditions: (SQL | undefined)[] = [isNull(people.deletedAt)];
  if (filter.matchNothing) conditions.push(sql`false`);
  if (filter.search) {
    conditions.push(searchCondition(filter.search, filter.searchNameOnly === true));
  }
  if (filter.status) conditions.push(eq(athletes.status, filter.status));
  if (filter.statuses) conditions.push(inArray(athletes.status, [...filter.statuses]));
  if (filter.athleteIds) {
    conditions.push(
      filter.athleteIds.length === 0 ? sql`false` : inArray(athletes.id, [...filter.athleteIds]),
    );
  }
  if (filter.technicalLevelId) {
    conditions.push(eq(athletes.technicalLevelId, filter.technicalLevelId));
  }
  if (filter.modalityId) {
    conditions.push(sql`exists (
      select 1 from ${athleteModalities}
      join ${modalities} on ${modalities.id} = ${athleteModalities.modalityId}
      where ${athleteModalities.athleteId} = ${athletes.id}
        and ${athleteModalities.endedAt} is null
        and (${modalities.id} = ${filter.modalityId} or ${modalities.parentId} = ${filter.modalityId})
    )`);
  }
  if (filter.birthDate) {
    // An athlete with no birth date has no category.
    conditions.push(sql`${people.birthDate} is not null`);
    if (filter.birthDate.from) conditions.push(gte(people.birthDate, filter.birthDate.from));
    if (filter.birthDate.to) conditions.push(lte(people.birthDate, filter.birthDate.to));
  }
  const where = and(...conditions);

  const [totals] = await db
    .select({ total: count() })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(where);
  const rows = await db
    .select({
      id: athletes.id,
      registrationNumber: athletes.registrationNumber,
      fullName: people.fullName,
      birthDate: people.birthDate,
      status: athletes.status,
      hasPhoto: sql<boolean>`${people.photoFileId} is not null`,
      levelId: technicalLevels.id,
      levelName: technicalLevels.name,
    })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .leftJoin(technicalLevels, eq(technicalLevels.id, athletes.technicalLevelId))
    .where(where)
    .orderBy(asc(people.fullName), asc(athletes.registrationNumber))
    .limit(filter.limit)
    .offset(filter.offset);
  return {
    rows: rows.map(({ levelId, levelName, ...row }) => ({
      ...row,
      technicalLevel:
        levelId !== null && levelName !== null ? { id: levelId, name: levelName } : null,
    })),
    total: totals?.total ?? 0,
  };
}

export interface AthleteRecord {
  athlete: AthleteRow;
  person: PersonRow;
}

/** The athlete and its person, or undefined (a soft-deleted person hides the athlete). */
export async function findAthlete(db: DbExecutor, id: string): Promise<AthleteRecord | undefined> {
  const [row] = await db
    .select({ athlete: athletes, person: people })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(eq(athletes.id, id), isNull(people.deletedAt)));
  return row;
}

/** As `findAthlete`, with both rows locked until the transaction ends. */
export async function lockAthlete(
  tx: DbTransaction,
  id: string,
): Promise<AthleteRecord | undefined> {
  const [row] = await tx
    .select({ athlete: athletes, person: people })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(eq(athletes.id, id), isNull(people.deletedAt)))
    .for('update');
  return row;
}

export async function findTechnicalLevel(
  db: DbExecutor,
  id: string,
): Promise<{ id: string; name: string; active: boolean } | undefined> {
  const [row] = await db
    .select({ id: technicalLevels.id, name: technicalLevels.name, active: technicalLevels.active })
    .from(technicalLevels)
    .where(eq(technicalLevels.id, id));
  return row;
}

export async function findModality(
  db: DbExecutor,
  id: string,
): Promise<{ id: string; active: boolean } | undefined> {
  const [row] = await db
    .select({ id: modalities.id, active: modalities.active })
    .from(modalities)
    .where(eq(modalities.id, id));
  return row;
}

export interface CurrentModality {
  id: string;
  name: string;
  parentId: string | null;
  startedAt: string;
}

/** The open modality rows of several athletes, by name, keyed by athlete id. */
export async function currentModalitiesOf(
  db: DbExecutor,
  athleteIds: readonly string[],
): Promise<Map<string, CurrentModality[]>> {
  const byAthlete = new Map<string, CurrentModality[]>();
  if (athleteIds.length === 0) return byAthlete;
  const rows = await db
    .select({
      athleteId: athleteModalities.athleteId,
      id: modalities.id,
      name: modalities.name,
      parentId: modalities.parentId,
      startedAt: athleteModalities.startedAt,
    })
    .from(athleteModalities)
    .innerJoin(modalities, eq(modalities.id, athleteModalities.modalityId))
    .where(
      and(inArray(athleteModalities.athleteId, [...athleteIds]), isNull(athleteModalities.endedAt)),
    )
    .orderBy(asc(modalities.name));
  for (const { athleteId, ...modality } of rows) {
    byAthlete.set(athleteId, [...(byAthlete.get(athleteId) ?? []), modality]);
  }
  return byAthlete;
}

/** The athlete's open modality rows, by name. */
export async function currentModalities(
  db: DbExecutor,
  athleteId: string,
): Promise<CurrentModality[]> {
  return db
    .select({
      id: modalities.id,
      name: modalities.name,
      parentId: modalities.parentId,
      startedAt: athleteModalities.startedAt,
    })
    .from(athleteModalities)
    .innerJoin(modalities, eq(modalities.id, athleteModalities.modalityId))
    .where(and(eq(athleteModalities.athleteId, athleteId), isNull(athleteModalities.endedAt)))
    .orderBy(asc(modalities.name));
}

export type PersonChanges = Partial<
  Pick<
    PersonRow,
    | 'fullName'
    | 'cpf'
    | 'rg'
    | 'birthDate'
    | 'sex'
    | 'phone'
    | 'contactEmail'
    | 'addressZip'
    | 'addressStreet'
    | 'addressNumber'
    | 'addressComplement'
    | 'addressDistrict'
    | 'addressCity'
    | 'addressState'
  >
>;

export async function updatePerson(
  tx: DbTransaction,
  personId: string,
  changes: PersonChanges,
): Promise<void> {
  await tx.update(people).set(changes).where(eq(people.id, personId));
}

export type AthleteChanges = Partial<
  Pick<
    AthleteRow,
    | 'schoolName'
    | 'schoolGrade'
    | 'shirtSize'
    | 'shortsSize'
    | 'shoeSize'
    | 'emergencyContactName'
    | 'emergencyContactPhone'
    | 'bloodType'
    | 'allergies'
    | 'medicalNotes'
    | 'imageConsent'
    | 'imageConsentAt'
    | 'technicalLevelId'
    | 'status'
    | 'leftAt'
    | 'cbatNumber'
    | 'cbatInscriptionValidUntil'
    | 'susCardNumber'
  >
>;

export async function updateAthlete(
  tx: DbTransaction,
  athleteId: string,
  changes: AthleteChanges,
): Promise<void> {
  await tx.update(athletes).set(changes).where(eq(athletes.id, athleteId));
}

export async function insertLevelHistory(
  tx: DbTransaction,
  values: { athleteId: string; technicalLevelId: string; changedBy: string },
): Promise<void> {
  await tx.insert(athleteLevelHistory).values(values);
}

/** True when the athlete has an open row for this modality. */
export async function hasOpenModality(
  db: DbExecutor,
  athleteId: string,
  modalityId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: athleteModalities.id })
    .from(athleteModalities)
    .where(
      and(
        eq(athleteModalities.athleteId, athleteId),
        eq(athleteModalities.modalityId, modalityId),
        isNull(athleteModalities.endedAt),
      ),
    );
  return row !== undefined;
}

export async function insertAthleteModality(
  tx: DbTransaction,
  values: { athleteId: string; modalityId: string; startedAt: string },
): Promise<void> {
  await tx.insert(athleteModalities).values(values);
}

/** Closes the open row for this modality; false when there is none. The row is kept. */
export async function endAthleteModality(
  tx: DbTransaction,
  athleteId: string,
  modalityId: string,
  endedAt: string,
): Promise<boolean> {
  const rows = await tx
    .update(athleteModalities)
    .set({ endedAt })
    .where(
      and(
        eq(athleteModalities.athleteId, athleteId),
        eq(athleteModalities.modalityId, modalityId),
        isNull(athleteModalities.endedAt),
      ),
    )
    .returning({ id: athleteModalities.id });
  return rows.length > 0;
}

/** The four socioeconomic fields of M4 (M4-D17); `extra` is never read or written here. */
export interface SocioeconomicValues {
  familyIncomeRange: string | null;
  householdSize: number | null;
  schoolType: string | null;
  socialProgram: boolean | null;
}

/** The athlete's socioeconomic row, or undefined when there is none yet. */
export async function findSocioeconomic(
  db: DbExecutor,
  athleteId: string,
): Promise<SocioeconomicValues | undefined> {
  const [row] = await db
    .select({
      familyIncomeRange: athleteSocioeconomic.familyIncomeRange,
      householdSize: athleteSocioeconomic.householdSize,
      schoolType: athleteSocioeconomic.schoolType,
      socialProgram: athleteSocioeconomic.socialProgram,
    })
    .from(athleteSocioeconomic)
    .where(eq(athleteSocioeconomic.athleteId, athleteId));
  return row;
}

/** Writes the four fields, creating the row when the athlete has none; `extra` stays as it is. */
export async function upsertSocioeconomic(
  tx: DbTransaction,
  athleteId: string,
  values: SocioeconomicValues,
): Promise<void> {
  await tx
    .insert(athleteSocioeconomic)
    .values({ athleteId, ...values })
    .onConflictDoUpdate({ target: athleteSocioeconomic.athleteId, set: values });
}

/** Points the person at a new photo. The previous file row and object stay (M4-D5). */
export async function setPersonPhoto(
  tx: DbTransaction,
  personId: string,
  photoFileId: string,
): Promise<void> {
  await tx.update(people).set({ photoFileId }).where(eq(people.id, personId));
}

// Guardians (M4-D8, M4-D10)

export type GuardianRelationship = (typeof athleteGuardians.$inferSelect)['relationship'];

/** One guardian link with the guardian person's contact data. */
export interface GuardianRow {
  personId: string;
  fullName: string;
  relationship: GuardianRelationship;
  isPrimary: boolean;
  phone: string | null;
  contactEmail: string | null;
}

const guardianColumns = {
  personId: people.id,
  fullName: people.fullName,
  relationship: athleteGuardians.relationship,
  isPrimary: athleteGuardians.isPrimary,
  phone: people.phone,
  contactEmail: people.contactEmail,
};

/** The athlete's guardians: the primary first, then by name. */
export async function listGuardians(db: DbExecutor, athleteId: string): Promise<GuardianRow[]> {
  return db
    .select(guardianColumns)
    .from(athleteGuardians)
    .innerJoin(people, eq(people.id, athleteGuardians.guardianPersonId))
    .where(eq(athleteGuardians.athleteId, athleteId))
    .orderBy(desc(athleteGuardians.isPrimary), asc(people.fullName), asc(people.id));
}

/** One link with its person, or undefined when this person is not the athlete's guardian. */
export async function findGuardian(
  db: DbExecutor,
  athleteId: string,
  personId: string,
): Promise<GuardianRow | undefined> {
  const [row] = await db
    .select(guardianColumns)
    .from(athleteGuardians)
    .innerJoin(people, eq(people.id, athleteGuardians.guardianPersonId))
    .where(
      and(
        eq(athleteGuardians.athleteId, athleteId),
        eq(athleteGuardians.guardianPersonId, personId),
      ),
    );
  return row;
}

export async function countGuardians(db: DbExecutor, athleteId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(athleteGuardians)
    .where(eq(athleteGuardians.athleteId, athleteId));
  return row?.total ?? 0;
}

/** The person with this CPF (digits only), deleted or not: CPFs are unique for good. */
export async function findPersonByCpf(
  db: DbExecutor,
  cpf: string,
): Promise<{ id: string } | undefined> {
  const [row] = await db.select({ id: people.id }).from(people).where(eq(people.cpf, cpf));
  return row;
}

/** Locks a person's row until the transaction ends; undefined when there is none. */
export async function lockPerson(
  tx: DbTransaction,
  personId: string,
): Promise<{ id: string; fullName: string; contactEmail: string | null } | undefined> {
  const [row] = await tx
    .select({ id: people.id, fullName: people.fullName, contactEmail: people.contactEmail })
    .from(people)
    .where(eq(people.id, personId))
    .for('update');
  return row;
}

export async function insertGuardianPerson(
  tx: DbTransaction,
  values: { fullName: string; cpf: string; phone: string | null; contactEmail: string | null },
): Promise<string> {
  const [row] = await tx.insert(people).values(values).returning({ id: people.id });
  if (!row) throw new Error('people insert returned no row');
  return row.id;
}

export async function insertGuardian(
  tx: DbTransaction,
  values: {
    athleteId: string;
    guardianPersonId: string;
    relationship: GuardianRelationship;
    isPrimary: boolean;
  },
): Promise<void> {
  await tx.insert(athleteGuardians).values(values);
}

export async function updateGuardian(
  tx: DbTransaction,
  athleteId: string,
  personId: string,
  changes: Partial<{ relationship: GuardianRelationship; isPrimary: boolean }>,
): Promise<void> {
  await tx
    .update(athleteGuardians)
    .set(changes)
    .where(
      and(
        eq(athleteGuardians.athleteId, athleteId),
        eq(athleteGuardians.guardianPersonId, personId),
      ),
    );
}

/**
 * Clears the athlete's primary flag on every guardian but `exceptPersonId`; returns the person
 * ids it cleared (at most one: the partial unique index).
 */
export async function clearPrimaryGuardian(
  tx: DbTransaction,
  athleteId: string,
  exceptPersonId: string,
): Promise<string[]> {
  const rows = await tx
    .update(athleteGuardians)
    .set({ isPrimary: false })
    .where(
      and(
        eq(athleteGuardians.athleteId, athleteId),
        eq(athleteGuardians.isPrimary, true),
        ne(athleteGuardians.guardianPersonId, exceptPersonId),
      ),
    )
    .returning({ personId: athleteGuardians.guardianPersonId });
  return rows.map((row) => row.personId);
}

export async function deleteGuardian(
  tx: DbTransaction,
  athleteId: string,
  personId: string,
): Promise<void> {
  await tx
    .delete(athleteGuardians)
    .where(
      and(
        eq(athleteGuardians.athleteId, athleteId),
        eq(athleteGuardians.guardianPersonId, personId),
      ),
    );
}
