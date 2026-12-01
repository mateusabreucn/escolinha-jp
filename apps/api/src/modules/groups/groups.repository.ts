import { and, asc, eq, gte, ilike, inArray, isNull, lte, sql, type SQL } from 'drizzle-orm';
import {
  athleteModalities,
  athletes,
  categories,
  coaches,
  groupCoaches,
  groupMembers,
  groupRecommendedModalities,
  groups,
  modalities,
  people,
  technicalLevels,
  userRoles,
  users,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

export type GroupRow = typeof groups.$inferSelect;
export type GroupCoachRole = (typeof groupCoaches.$inferSelect)['role'];
export type AthleteStatus = (typeof athletes.$inferSelect)['status'];

export interface CategoryRow {
  id: string;
  name: string;
  ageMin: number | null;
  ageMax: number | null;
  position: number;
  active: boolean;
}

export interface Ref {
  id: string;
  name: string;
}

/** `%`, `_` and `\` typed in a search match themselves, not as LIKE wildcards. */
function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

// Coaches

/** Active users who hold the coach role now, with their coach profile id (M5-D4). */
export async function listActiveCoaches(db: DbExecutor): Promise<Ref[]> {
  return db
    .select({ id: coaches.id, name: people.fullName })
    .from(coaches)
    .innerJoin(users, eq(users.id, coaches.userId))
    .innerJoin(people, eq(people.id, users.personId))
    .where(and(eq(users.status, 'active'), holdsCoachRole()))
    .orderBy(asc(people.fullName), asc(coaches.id));
}

function holdsCoachRole(): SQL {
  return sql`exists (
    select 1 from ${userRoles}
    where ${userRoles.userId} = ${users.id} and ${userRoles.role} = 'coach'
  )`;
}

/** Which of these coach profile ids belong to an active user who holds the coach role now. */
export async function usableCoachIds(db: DbExecutor, ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ id: coaches.id })
    .from(coaches)
    .innerJoin(users, eq(users.id, coaches.userId))
    .where(and(inArray(coaches.id, [...ids]), eq(users.status, 'active'), holdsCoachRole()));
  return rows.map((row) => row.id);
}

/** The caller's coach profile id, when they hold the coach role now. */
export async function coachIdOfUser(db: DbExecutor, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: coaches.id })
    .from(coaches)
    .innerJoin(users, eq(users.id, coaches.userId))
    .where(and(eq(coaches.userId, userId), holdsCoachRole()));
  return row?.id ?? null;
}

// Catalog checks for the hints

export async function activeLevelIds(db: DbExecutor, ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ id: technicalLevels.id })
    .from(technicalLevels)
    .where(and(inArray(technicalLevels.id, [...ids]), eq(technicalLevels.active, true)));
  return rows.map((row) => row.id);
}

export async function activeCategoryIds(db: DbExecutor, ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(inArray(categories.id, [...ids]), eq(categories.active, true)));
  return rows.map((row) => row.id);
}

export async function activeModalityIds(db: DbExecutor, ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ id: modalities.id })
    .from(modalities)
    .where(and(inArray(modalities.id, [...ids]), eq(modalities.active, true)));
  return rows.map((row) => row.id);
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

// Groups

export interface GroupListFilter {
  search?: string | undefined;
  active?: boolean | undefined;
  /** Only groups this coach profile is on. */
  coachId?: string | undefined;
}

export async function listGroupRows(db: DbExecutor, filter: GroupListFilter): Promise<GroupRow[]> {
  const conditions: (SQL | undefined)[] = [];
  if (filter.active !== undefined) conditions.push(eq(groups.active, filter.active));
  if (filter.search) conditions.push(ilike(groups.name, containsPattern(filter.search)));
  if (filter.coachId) {
    conditions.push(sql`exists (
      select 1 from ${groupCoaches}
      where ${groupCoaches.groupId} = ${groups.id} and ${groupCoaches.coachId} = ${filter.coachId}
    )`);
  }
  return db
    .select()
    .from(groups)
    .where(and(...conditions))
    .orderBy(asc(groups.name), asc(groups.id));
}

export async function findGroupRow(db: DbExecutor, id: string): Promise<GroupRow | undefined> {
  const [row] = await db.select().from(groups).where(eq(groups.id, id));
  return row;
}

/** The group row, locked until the transaction ends: roster and coach writes run one at a time. */
export async function lockGroupRow(tx: DbTransaction, id: string): Promise<GroupRow | undefined> {
  const [row] = await tx.select().from(groups).where(eq(groups.id, id)).for('update');
  return row;
}

export interface GroupValues {
  name: string;
  color: string | null;
  recommendedLevelId: string | null;
  recommendedCategoryId: string | null;
}

export async function insertGroup(
  tx: DbTransaction,
  values: GroupValues & { createdBy: string },
): Promise<GroupRow> {
  const [row] = await tx.insert(groups).values(values).returning();
  if (!row) throw new Error('group insert returned nothing');
  return row;
}

export async function updateGroupRow(
  tx: DbTransaction,
  id: string,
  values: Partial<GroupValues & { active: boolean }>,
): Promise<void> {
  if (Object.keys(values).length === 0) return;
  await tx.update(groups).set(values).where(eq(groups.id, id));
}

// Hints and coaches of the groups on a page

export interface GroupCoachEntry {
  groupId: string;
  coachId: string;
  userId: string;
  name: string;
  role: GroupCoachRole;
  /** The user is active and holds the coach role now; false for an ex-coach kept on the group. */
  active: boolean;
}

export async function coachesOfGroups(
  db: DbExecutor,
  groupIds: readonly string[],
): Promise<GroupCoachEntry[]> {
  if (groupIds.length === 0) return [];
  return db
    .select({
      groupId: groupCoaches.groupId,
      coachId: groupCoaches.coachId,
      userId: coaches.userId,
      name: people.fullName,
      role: groupCoaches.role,
      active: sql<boolean>`(${users.status} = 'active' and ${holdsCoachRole()})`,
    })
    .from(groupCoaches)
    .innerJoin(coaches, eq(coaches.id, groupCoaches.coachId))
    .innerJoin(users, eq(users.id, coaches.userId))
    .innerJoin(people, eq(people.id, users.personId))
    .where(inArray(groupCoaches.groupId, [...groupIds]))
    .orderBy(asc(groupCoaches.role), asc(people.fullName), asc(groupCoaches.coachId));
}

export async function insertGroupCoach(
  tx: DbTransaction,
  groupId: string,
  coachId: string,
  role: GroupCoachRole,
): Promise<void> {
  await tx.insert(groupCoaches).values({ groupId, coachId, role });
}

export async function updateGroupCoachRole(
  tx: DbTransaction,
  groupId: string,
  coachId: string,
  role: GroupCoachRole,
): Promise<void> {
  await tx
    .update(groupCoaches)
    .set({ role })
    .where(and(eq(groupCoaches.groupId, groupId), eq(groupCoaches.coachId, coachId)));
}

export async function deleteGroupCoach(
  tx: DbTransaction,
  groupId: string,
  coachId: string,
): Promise<void> {
  await tx
    .delete(groupCoaches)
    .where(and(eq(groupCoaches.groupId, groupId), eq(groupCoaches.coachId, coachId)));
}

export async function refsOf(
  db: DbExecutor,
  table: 'level' | 'category',
  ids: readonly string[],
): Promise<Map<string, Ref>> {
  if (ids.length === 0) return new Map();
  const rows =
    table === 'level'
      ? await db
          .select({ id: technicalLevels.id, name: technicalLevels.name })
          .from(technicalLevels)
          .where(inArray(technicalLevels.id, [...ids]))
      : await db
          .select({ id: categories.id, name: categories.name })
          .from(categories)
          .where(inArray(categories.id, [...ids]));
  return new Map(rows.map((row) => [row.id, row]));
}

export async function modalitiesOfGroups(
  db: DbExecutor,
  groupIds: readonly string[],
): Promise<{ groupId: string; id: string; name: string }[]> {
  if (groupIds.length === 0) return [];
  return db
    .select({
      groupId: groupRecommendedModalities.groupId,
      id: modalities.id,
      name: modalities.name,
    })
    .from(groupRecommendedModalities)
    .innerJoin(modalities, eq(modalities.id, groupRecommendedModalities.modalityId))
    .where(inArray(groupRecommendedModalities.groupId, [...groupIds]))
    .orderBy(asc(modalities.name), asc(modalities.id));
}

export async function replaceGroupModalities(
  tx: DbTransaction,
  groupId: string,
  modalityIds: readonly string[],
): Promise<void> {
  await tx
    .delete(groupRecommendedModalities)
    .where(eq(groupRecommendedModalities.groupId, groupId));
  if (modalityIds.length === 0) return;
  await tx
    .insert(groupRecommendedModalities)
    .values(modalityIds.map((modalityId) => ({ groupId, modalityId })));
}

/** Athletes with an open membership, per group. */
export async function openMemberCounts(
  db: DbExecutor,
  groupIds: readonly string[],
): Promise<Map<string, number>> {
  if (groupIds.length === 0) return new Map();
  const rows = await db
    .select({ groupId: groupMembers.groupId, total: sql<number>`count(*)::int` })
    .from(groupMembers)
    .where(and(inArray(groupMembers.groupId, [...groupIds]), isNull(groupMembers.leftAt)))
    .groupBy(groupMembers.groupId);
  return new Map(rows.map((row) => [row.groupId, row.total]));
}

// Roster

export interface MembershipRow {
  membershipId: string;
  athleteId: string;
  fullName: string;
  birthDate: string | null;
  status: AthleteStatus;
  technicalLevel: Ref | null;
  joinedAt: string;
  leftAt: string | null;
}

/** Every stay of every athlete in the group, by name then join date. The service filters by date. */
export async function listMemberships(db: DbExecutor, groupId: string): Promise<MembershipRow[]> {
  const rows = await db
    .select({
      membershipId: groupMembers.id,
      athleteId: groupMembers.athleteId,
      fullName: people.fullName,
      birthDate: people.birthDate,
      status: athletes.status,
      levelId: technicalLevels.id,
      levelName: technicalLevels.name,
      joinedAt: groupMembers.joinedAt,
      leftAt: groupMembers.leftAt,
    })
    .from(groupMembers)
    .innerJoin(athletes, eq(athletes.id, groupMembers.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .leftJoin(technicalLevels, eq(technicalLevels.id, athletes.technicalLevelId))
    .where(and(eq(groupMembers.groupId, groupId), isNull(people.deletedAt)))
    .orderBy(asc(people.fullName), asc(groupMembers.joinedAt), asc(groupMembers.id));
  return rows.map(({ levelId, levelName, ...row }) => ({
    ...row,
    technicalLevel:
      levelId !== null && levelName !== null ? { id: levelId, name: levelName } : null,
  }));
}

export interface AthleteStatusRow {
  id: string;
  status: AthleteStatus;
}

/** The athletes among `ids` that exist and whose person is not deleted. */
export async function findAthleteStatuses(
  db: DbExecutor,
  ids: readonly string[],
): Promise<AthleteStatusRow[]> {
  if (ids.length === 0) return [];
  return db
    .select({ id: athletes.id, status: athletes.status })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(inArray(athletes.id, [...ids]), isNull(people.deletedAt)));
}

export interface StayRow {
  athleteId: string;
  joinedAt: string;
  leftAt: string | null;
}

/** The stays of these athletes in this group, open or closed. */
export async function staysOf(
  db: DbExecutor,
  groupId: string,
  athleteIds: readonly string[],
): Promise<StayRow[]> {
  if (athleteIds.length === 0) return [];
  return db
    .select({
      athleteId: groupMembers.athleteId,
      joinedAt: groupMembers.joinedAt,
      leftAt: groupMembers.leftAt,
    })
    .from(groupMembers)
    .where(
      and(eq(groupMembers.groupId, groupId), inArray(groupMembers.athleteId, [...athleteIds])),
    );
}

export async function insertMembership(
  tx: DbTransaction,
  values: { groupId: string; athleteId: string; joinedAt: string; addedBy: string },
): Promise<void> {
  await tx.insert(groupMembers).values(values);
}

export async function findOpenMembership(
  tx: DbTransaction,
  groupId: string,
  athleteId: string,
): Promise<{ id: string; joinedAt: string } | undefined> {
  const [row] = await tx
    .select({ id: groupMembers.id, joinedAt: groupMembers.joinedAt })
    .from(groupMembers)
    .where(
      and(
        eq(groupMembers.groupId, groupId),
        eq(groupMembers.athleteId, athleteId),
        isNull(groupMembers.leftAt),
      ),
    );
  return row;
}

export async function closeMembership(
  tx: DbTransaction,
  membershipId: string,
  leftAt: string,
): Promise<void> {
  await tx.update(groupMembers).set({ leftAt }).where(eq(groupMembers.id, membershipId));
}

/**
 * Deletes a stay that started and ended the same day: an undo of a wrong add (M5-D16). Nothing
 * references `group_members`, so no other row is left pointing at it.
 */
export async function deleteMembership(tx: DbTransaction, membershipId: string): Promise<void> {
  await tx.delete(groupMembers).where(eq(groupMembers.id, membershipId));
}

// Suggestions (M5-D17)

export interface SuggestionFilter {
  groupId: string;
  levelId: string | null;
  /** Inclusive birth-date bounds of the recommended category; `null` bound = open. */
  birthDate: { from: string | null; to: string | null } | null;
  /** The recommended category can match nobody (it is inactive). */
  matchNothing: boolean;
  modalityIds: readonly string[];
  limit: number;
}

export interface SuggestionRow {
  athleteId: string;
  fullName: string;
  birthDate: string | null;
  technicalLevel: Ref | null;
}

/** Active athletes with no open membership in the group that fit every hint that is set. */
export async function suggestAthletes(
  db: DbExecutor,
  filter: SuggestionFilter,
): Promise<SuggestionRow[]> {
  const conditions: (SQL | undefined)[] = [
    eq(athletes.status, 'active'),
    isNull(people.deletedAt),
    sql`not exists (
      select 1 from ${groupMembers}
      where ${groupMembers.groupId} = ${filter.groupId}
        and ${groupMembers.athleteId} = ${athletes.id}
        and ${groupMembers.leftAt} is null
    )`,
  ];
  if (filter.matchNothing) conditions.push(sql`false`);
  if (filter.levelId) conditions.push(eq(athletes.technicalLevelId, filter.levelId));
  if (filter.birthDate) {
    // An athlete with no birth date has no category.
    conditions.push(sql`${people.birthDate} is not null`);
    if (filter.birthDate.from) conditions.push(gte(people.birthDate, filter.birthDate.from));
    if (filter.birthDate.to) conditions.push(lte(people.birthDate, filter.birthDate.to));
  }
  if (filter.modalityIds.length > 0) {
    conditions.push(sql`exists (
      select 1 from ${athleteModalities}
      join ${modalities} on ${modalities.id} = ${athleteModalities.modalityId}
      where ${athleteModalities.athleteId} = ${athletes.id}
        and ${athleteModalities.endedAt} is null
        and (${inArray(modalities.id, [...filter.modalityIds])}
          or ${inArray(modalities.parentId, [...filter.modalityIds])})
    )`);
  }
  const rows = await db
    .select({
      athleteId: athletes.id,
      fullName: people.fullName,
      birthDate: people.birthDate,
      levelId: technicalLevels.id,
      levelName: technicalLevels.name,
    })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .leftJoin(technicalLevels, eq(technicalLevels.id, athletes.technicalLevelId))
    .where(and(...conditions))
    .orderBy(asc(people.fullName), asc(athletes.registrationNumber))
    .limit(filter.limit);
  return rows.map(({ levelId, levelName, ...row }) => ({
    ...row,
    technicalLevel:
      levelId !== null && levelName !== null ? { id: levelId, name: levelName } : null,
  }));
}
