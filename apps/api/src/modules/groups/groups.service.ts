import { can, categoryFor, isMemberOn, type Actor, type GroupRef } from '@escolinha/shared';
import type { z } from 'zod';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import { localDay, localYear } from '../../lib/rio-verde-date.js';
import {
  activeCategories,
  activeCategoryIds,
  activeLevelIds,
  activeModalityIds,
  closeMembership,
  coachesOfGroups,
  deleteMembership,
  coachIdOfUser,
  deleteGroupCoach,
  findAthleteStatuses,
  findGroupRow,
  findOpenMembership,
  insertGroup,
  insertGroupCoach,
  insertMembership,
  listActiveCoaches,
  listGroupRows,
  listMemberships,
  lockGroupRow,
  modalitiesOfGroups,
  openMemberCounts,
  refsOf,
  replaceGroupModalities,
  staysOf,
  suggestAthletes,
  updateGroupCoachRole,
  updateGroupRow,
  usableCoachIds,
  type CategoryRow,
  type GroupCoachEntry,
  type GroupRow,
  type GroupValues,
  type Ref,
} from './groups.repository.js';
import type {
  addMembersBodySchema,
  addMembersResultSchema,
  coachListSchema,
  createGroupBodySchema,
  groupListQuerySchema,
  groupListSchema,
  groupSchema,
  leaveBodySchema,
  leaveResultSchema,
  memberListSchema,
  membersQuerySchema,
  putGroupCoachesBodySchema,
  suggestionListSchema,
  updateGroupBodySchema,
} from './groups.schemas.js';

export interface GroupsDeps {
  db: Db;
  /** The clock for "today" in Rio Verde and the category's reference year. */
  now: () => Date;
}

/** What a route passes about the request: the client IP for the audit entry. */
export interface RequestMeta {
  ip: string | null;
}

/** The audit entity of every group action: roster and coach changes hang from their group. */
const ENTITY = 'group';
const SUGGESTION_LIMIT = 50;

const groupInactive = () =>
  new HttpError(
    409,
    'group_inactive',
    'Este grupo está desativado. Reative o grupo para fazer alterações.',
  );
const groupActive = () => new HttpError(409, 'group_active', 'Este grupo já está ativo.');
const groupNotFound = () => notFound('group_not_found', 'Grupo não encontrado.');
const invalidLevel = () =>
  new HttpError(400, 'invalid_level', 'Escolha um nível técnico ativo da lista.');
const invalidCategory = () =>
  new HttpError(400, 'invalid_category', 'Escolha uma categoria ativa da lista.');
const invalidModality = () =>
  new HttpError(400, 'invalid_modality', 'Escolha modalidades ativas da lista.');
const invalidCoach = () =>
  new HttpError(
    400,
    'invalid_coach',
    'Escolha apenas treinadores ativos. Algum treinador da lista não existe ou está inativo.',
  );
const coachProfileMissing = () =>
  new HttpError(
    409,
    'coach_profile_missing',
    'Seu perfil de treinador(a) não foi encontrado. Peça à coordenação para revisar seu acesso.',
  );
const joinedInFuture = () =>
  new HttpError(400, 'joined_in_future', 'A data de entrada não pode estar no futuro.');
const leftInFuture = () =>
  new HttpError(400, 'left_in_future', 'A data de saída não pode estar no futuro.');
const invalidLeftDate = () =>
  new HttpError(
    400,
    'invalid_left_date',
    'A data de saída precisa ser depois da data de entrada do atleta no grupo.',
  );
const memberNotFound = () =>
  notFound('member_not_found', 'Este atleta não está no grupo no momento.');

// Reading groups

/** A loaded group with its coaches, as the policies want it (M5 spec §4.1). */
interface LoadedGroup {
  row: GroupRow;
  coaches: GroupCoachEntry[];
  ref: GroupRef;
}

function refOf(row: GroupRow, coaches: readonly GroupCoachEntry[]): GroupRef {
  return {
    groupId: row.id,
    coaches: coaches.map((coach) => ({ userId: coach.userId, role: coach.role })),
  };
}

async function loadGroup(db: DbExecutor, row: GroupRow): Promise<LoadedGroup> {
  const coaches = await coachesOfGroups(db, [row.id]);
  return { row, coaches, ref: refOf(row, coaches) };
}

/** Loads the group, answering 404 when it does not exist or the actor may not read it. */
async function readableGroup(db: DbExecutor, actor: Actor, id: string): Promise<LoadedGroup> {
  const row = await findGroupRow(db, id);
  if (!row) throw groupNotFound();
  const group = await loadGroup(db, row);
  if (!can(actor, 'groups.read', group.ref)) throw groupNotFound();
  return group;
}

/**
 * Locks the group for a write and loads it with its coaches. The permission check on the loaded
 * rows comes next, in the caller: 404 here when the actor may not even see the group.
 */
async function lockedGroup(tx: DbTransaction, actor: Actor, id: string): Promise<LoadedGroup> {
  const row = await lockGroupRow(tx, id);
  if (!row) throw groupNotFound();
  const group = await loadGroup(tx, row);
  if (!can(actor, 'groups.read', group.ref)) throw groupNotFound();
  return group;
}

type GroupView = z.input<typeof groupSchema>;

async function viewsOf(db: DbExecutor, rows: readonly GroupRow[]): Promise<GroupView[]> {
  const ids = rows.map((row) => row.id);
  const [coaches, modalities, counts, levels, categories] = await Promise.all([
    coachesOfGroups(db, ids),
    modalitiesOfGroups(db, ids),
    openMemberCounts(db, ids),
    refsOf(
      db,
      'level',
      rows.flatMap((row) => (row.recommendedLevelId ? [row.recommendedLevelId] : [])),
    ),
    refsOf(
      db,
      'category',
      rows.flatMap((row) => (row.recommendedCategoryId ? [row.recommendedCategoryId] : [])),
    ),
  ]);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    color: row.color,
    active: row.active,
    recommendedLevel: (row.recommendedLevelId && levels.get(row.recommendedLevelId)) || null,
    recommendedCategory:
      (row.recommendedCategoryId && categories.get(row.recommendedCategoryId)) || null,
    modalities: modalities
      .filter((modality) => modality.groupId === row.id)
      .map(({ id, name }) => ({ id, name })),
    coaches: coaches
      .filter((coach) => coach.groupId === row.id)
      .map(({ coachId, userId, name, role, active }) => ({
        coachId,
        userId,
        name,
        role,
        active,
      })),
    memberCount: counts.get(row.id) ?? 0,
    createdAt: row.createdAt.toISOString(),
  }));
}

async function viewOf(db: DbExecutor, id: string): Promise<GroupView> {
  const row = await findGroupRow(db, id);
  if (!row) throw groupNotFound();
  const [view] = await viewsOf(db, [row]);
  if (!view) throw groupNotFound();
  return view;
}

export async function listCoaches(
  deps: GroupsDeps,
  actor: Actor,
): Promise<z.input<typeof coachListSchema>> {
  if (!can(actor, 'coaches.list')) throw forbidden();
  return listActiveCoaches(deps.db);
}

export async function listGroups(
  deps: GroupsDeps,
  actor: Actor,
  query: z.output<typeof groupListQuerySchema>,
): Promise<z.input<typeof groupListSchema>> {
  if (!can(actor, 'groups.list')) throw forbidden();
  let coachId: string | undefined;
  if (query.mine === 'true') {
    const mine = await coachIdOfUser(deps.db, actor.userId);
    // Staff who do not coach have no groups of their own.
    if (mine === null) return [];
    coachId = mine;
  }
  const rows = await listGroupRows(deps.db, {
    search: query.search === '' ? undefined : query.search,
    active: query.active === 'all' ? undefined : query.active === 'true',
    coachId,
  });
  return viewsOf(deps.db, rows);
}

export async function getGroup(deps: GroupsDeps, actor: Actor, id: string): Promise<GroupView> {
  const group = await readableGroup(deps.db, actor, id);
  return (await viewsOf(deps.db, [group.row]))[0] as GroupView;
}

// Writing groups

/** The hints that change must point to something active (an unchanged one may have retired since). */
async function checkHints(
  db: DbExecutor,
  hints: {
    levelId?: string | null | undefined;
    categoryId?: string | null | undefined;
    modalityIds?: readonly string[] | undefined;
  },
): Promise<void> {
  if (hints.levelId && (await activeLevelIds(db, [hints.levelId])).length === 0) {
    throw invalidLevel();
  }
  if (hints.categoryId && (await activeCategoryIds(db, [hints.categoryId])).length === 0) {
    throw invalidCategory();
  }
  if (hints.modalityIds && hints.modalityIds.length > 0) {
    const found = await activeModalityIds(db, hints.modalityIds);
    if (found.length !== hints.modalityIds.length) throw invalidModality();
  }
}

/** The group as the audit log records it: hints by id, modalities in a stable order. */
function auditSnapshot(
  row: Pick<GroupRow, 'name' | 'color' | 'recommendedLevelId' | 'recommendedCategoryId'>,
  modalityIds: readonly string[],
): Record<string, unknown> {
  return {
    name: row.name,
    color: row.color,
    recommendedLevelId: row.recommendedLevelId,
    recommendedCategoryId: row.recommendedCategoryId,
    modalityIds: [...modalityIds].sort(),
  };
}

export async function createGroup(
  deps: GroupsDeps,
  actor: Actor,
  body: z.output<typeof createGroupBodySchema>,
  meta: RequestMeta,
): Promise<GroupView> {
  if (!can(actor, 'groups.create')) throw forbidden();
  await checkHints(deps.db, {
    levelId: body.recommendedLevelId,
    categoryId: body.recommendedCategoryId,
    modalityIds: body.modalityIds,
  });
  const id = await deps.db.transaction(async (tx) => {
    const values: GroupValues = {
      name: body.name,
      color: body.color ?? null,
      recommendedLevelId: body.recommendedLevelId ?? null,
      recommendedCategoryId: body.recommendedCategoryId ?? null,
    };
    const row = await insertGroup(tx, { ...values, createdBy: actor.userId });
    const modalityIds = body.modalityIds ?? [];
    await replaceGroupModalities(tx, row.id, modalityIds);
    await recordAudit(tx, {
      actor,
      action: 'group.create',
      entity: ENTITY,
      entityId: row.id,
      after: auditSnapshot(row, modalityIds),
      ip: meta.ip,
    });
    // A coach who creates a group becomes its lead (M5-D3).
    const coachId = await coachIdOfUser(tx, actor.userId);
    if (coachId !== null) {
      await insertGroupCoach(tx, row.id, coachId, 'lead');
      await recordAudit(tx, {
        actor,
        action: 'group.coach_add',
        entity: ENTITY,
        entityId: row.id,
        after: { coachId, role: 'lead' },
        keyFields: ['coachId'],
        ip: meta.ip,
      });
    }
    return row.id;
  });
  return viewOf(deps.db, id);
}

export async function updateGroup(
  deps: GroupsDeps,
  actor: Actor,
  id: string,
  body: z.output<typeof updateGroupBodySchema>,
  meta: RequestMeta,
): Promise<GroupView> {
  await deps.db.transaction(async (tx) => {
    const group = await lockedGroup(tx, actor, id);
    if (!can(actor, 'groups.update', group.ref)) throw forbidden();
    if (!group.row.active) throw groupInactive();

    const current = group.row;
    const values: Partial<GroupValues> = {};
    if (body.name !== undefined) values.name = body.name;
    if (body.color !== undefined) values.color = body.color;
    if (body.recommendedLevelId !== undefined) values.recommendedLevelId = body.recommendedLevelId;
    if (body.recommendedCategoryId !== undefined) {
      values.recommendedCategoryId = body.recommendedCategoryId;
    }
    await checkHints(tx, {
      levelId:
        values.recommendedLevelId !== current.recommendedLevelId
          ? values.recommendedLevelId
          : undefined,
      categoryId:
        values.recommendedCategoryId !== current.recommendedCategoryId
          ? values.recommendedCategoryId
          : undefined,
      modalityIds: body.modalityIds,
    });

    const modalitiesBefore = (await modalitiesOfGroups(tx, [id])).map((modality) => modality.id);
    const modalitiesAfter = body.modalityIds ?? modalitiesBefore;
    await updateGroupRow(tx, id, values);
    if (body.modalityIds !== undefined) await replaceGroupModalities(tx, id, body.modalityIds);

    const after = { ...current, ...values };
    const before = auditSnapshot(current, modalitiesBefore);
    const next = auditSnapshot(after, modalitiesAfter);
    if (JSON.stringify(before) !== JSON.stringify(next)) {
      await recordAudit(tx, {
        actor,
        action: 'group.update',
        entity: ENTITY,
        entityId: id,
        before,
        after: next,
        ip: meta.ip,
      });
    }
  });
  return viewOf(deps.db, id);
}

/** Deactivates (`active: false`) or reactivates a group; nothing else changes (M5-D16). */
export async function setGroupActive(
  deps: GroupsDeps,
  actor: Actor,
  id: string,
  active: boolean,
  meta: RequestMeta,
): Promise<GroupView> {
  await deps.db.transaction(async (tx) => {
    const group = await lockedGroup(tx, actor, id);
    if (!can(actor, 'groups.deactivate', group.ref)) throw forbidden();
    if (group.row.active === active) throw active ? groupActive() : groupInactive();
    await updateGroupRow(tx, id, { active });
    await recordAudit(tx, {
      actor,
      action: active ? 'group.reactivate' : 'group.deactivate',
      entity: ENTITY,
      entityId: id,
      before: { active: !active },
      after: { active },
      ip: meta.ip,
    });
  });
  return viewOf(deps.db, id);
}

// Coaches of a group

export async function putGroupCoaches(
  deps: GroupsDeps,
  actor: Actor,
  id: string,
  body: z.output<typeof putGroupCoachesBodySchema>,
  meta: RequestMeta,
): Promise<GroupView> {
  await deps.db.transaction(async (tx) => {
    const group = await lockedGroup(tx, actor, id);
    if (!can(actor, 'groups.manageCoaches', group.ref)) throw forbidden();
    if (!group.row.active) throw groupInactive();

    const wanted = body.coaches;
    const currentByCoach = new Map(group.coaches.map((coach) => [coach.coachId, coach]));
    // A coach already on the group stays accepted even after losing the role (the panel saves
    // the list back whole); only a coach being added must be usable now.
    const usable = new Set(
      await usableCoachIds(
        tx,
        wanted.map((entry) => entry.coachId),
      ),
    );
    if (wanted.some((entry) => !currentByCoach.has(entry.coachId) && !usable.has(entry.coachId))) {
      throw invalidCoach();
    }
    // Lead and assistant no longer differ (DEV-181): no "at least one lead" rule. The column
    // stays; a coach listed without a role keeps theirs, and a new one is stored as assistant.

    const wantedByCoach = new Map(wanted.map((entry) => [entry.coachId, entry]));

    for (const coach of group.coaches) {
      if (wantedByCoach.has(coach.coachId)) continue;
      await deleteGroupCoach(tx, id, coach.coachId);
      await recordAudit(tx, {
        actor,
        action: 'group.coach_remove',
        entity: ENTITY,
        entityId: id,
        before: { coachId: coach.coachId, role: coach.role },
        keyFields: ['coachId'],
        ip: meta.ip,
      });
    }
    for (const entry of wanted) {
      const existing = currentByCoach.get(entry.coachId);
      if (!existing) {
        const role = entry.role ?? 'assistant';
        await insertGroupCoach(tx, id, entry.coachId, role);
        await recordAudit(tx, {
          actor,
          action: 'group.coach_add',
          entity: ENTITY,
          entityId: id,
          after: { coachId: entry.coachId, role },
          keyFields: ['coachId'],
          ip: meta.ip,
        });
      } else if (entry.role !== undefined && existing.role !== entry.role) {
        await updateGroupCoachRole(tx, id, entry.coachId, entry.role);
        await recordAudit(tx, {
          actor,
          action: 'group.update',
          entity: ENTITY,
          entityId: id,
          before: { coachId: entry.coachId, coachRole: existing.role },
          after: { coachId: entry.coachId, coachRole: entry.role },
          keyFields: ['coachId'],
          ip: meta.ip,
        });
      }
    }
  });
  return viewOf(deps.db, id);
}

/**
 * `POST /groups/:id/assume` (DEV-181): a user with the coach role adds themself to an active
 * group, for instance to replace a colleague. It never adds or removes anyone else. A caller who
 * already coaches the group gets it back unchanged (no audit). Audited as `group.coach_add` in
 * the same transaction. A coach with no coach profile (every grant path creates one, M5-D21)
 * answers 409 instead of creating it here.
 */
export async function assumeGroup(
  deps: GroupsDeps,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<GroupView> {
  await deps.db.transaction(async (tx) => {
    const group = await lockedGroup(tx, actor, id);
    if (!can(actor, 'groups.assume', group.ref)) throw forbidden();
    if (!group.row.active) throw groupInactive();
    if (group.coaches.some((coach) => coach.userId === actor.userId)) return;
    const coachId = await coachIdOfUser(tx, actor.userId);
    if (coachId === null) throw coachProfileMissing();
    await insertGroupCoach(tx, id, coachId, 'assistant');
    await recordAudit(tx, {
      actor,
      action: 'group.coach_add',
      entity: ENTITY,
      entityId: id,
      after: { coachId, role: 'assistant' },
      keyFields: ['coachId'],
      ip: meta.ip,
    });
  });
  return viewOf(deps.db, id);
}

// Roster (M5-D16)

type CategoryRef = Ref | null;

function categoryOf(
  birthDate: string | null,
  categories: readonly CategoryRow[],
  referenceYear: number,
): CategoryRef {
  if (birthDate === null) return null;
  const category = categoryFor(birthDate, categories, referenceYear);
  return category ? { id: category.id, name: category.name } : null;
}

export async function listMembers(
  deps: GroupsDeps,
  actor: Actor,
  id: string,
  query: z.output<typeof membersQuerySchema>,
): Promise<z.input<typeof memberListSchema>> {
  await readableGroup(deps.db, actor, id);
  const today = localDay(deps.now());
  const date = query.date ?? today;
  const [stays, categories] = await Promise.all([
    listMemberships(deps.db, id),
    activeCategories(deps.db),
  ]);
  const referenceYear = localYear(deps.now());
  const shown = query.history === 'true' ? stays : stays.filter((stay) => isMemberOn(stay, date));
  return {
    members: shown.map((stay) => ({
      athleteId: stay.athleteId,
      fullName: stay.fullName,
      category: categoryOf(stay.birthDate, categories, referenceYear),
      technicalLevel: stay.technicalLevel,
      status: stay.status,
      joinedAt: stay.joinedAt,
      leftAt: stay.leftAt,
    })),
  };
}

export async function addMembers(
  deps: GroupsDeps,
  actor: Actor,
  id: string,
  body: z.output<typeof addMembersBodySchema>,
  meta: RequestMeta,
): Promise<z.input<typeof addMembersResultSchema>> {
  const today = localDay(deps.now());
  const joinedAt = body.joinedAt ?? today;
  return deps.db.transaction(async (tx) => {
    const group = await lockedGroup(tx, actor, id);
    if (!can(actor, 'groups.manageMembers', group.ref)) throw forbidden();
    if (!group.row.active) throw groupInactive();
    if (joinedAt > today) throw joinedInFuture();

    const [known, stays] = await Promise.all([
      findAthleteStatuses(tx, body.athleteIds),
      staysOf(tx, id, body.athleteIds),
    ]);
    const statusOf = new Map(known.map((athlete) => [athlete.id, athlete.status]));
    const results: z.input<typeof addMembersResultSchema>['results'] = [];

    for (const athleteId of body.athleteIds) {
      const status = statusOf.get(athleteId);
      const athleteStays = stays.filter((stay) => stay.athleteId === athleteId);
      if (status === undefined) {
        results.push({ athleteId, result: 'athlete_not_found' });
      } else if (athleteStays.some((stay) => stay.leftAt === null)) {
        results.push({ athleteId, result: 'already_member' });
      } else if (status === 'inactive') {
        results.push({ athleteId, result: 'athlete_inactive' });
      } else if (athleteStays.some((stay) => stay.leftAt !== null && stay.leftAt > joinedAt)) {
        // A new stay must start on or after the day an earlier one ended.
        results.push({ athleteId, result: 'overlaps_history' });
      } else {
        await insertMembership(tx, { groupId: id, athleteId, joinedAt, addedBy: actor.userId });
        await recordAudit(tx, {
          actor,
          action: 'group.member_add',
          entity: ENTITY,
          entityId: id,
          after: { athleteId, joinedAt },
          keyFields: ['athleteId'],
          ip: meta.ip,
        });
        results.push({ athleteId, result: 'added' });
      }
    }
    return { results };
  });
}

export async function leaveGroup(
  deps: GroupsDeps,
  actor: Actor,
  id: string,
  athleteId: string,
  body: z.output<typeof leaveBodySchema>,
  meta: RequestMeta,
): Promise<z.input<typeof leaveResultSchema>> {
  const today = localDay(deps.now());
  const leftAt = body.leftAt ?? today;
  return deps.db.transaction(async (tx) => {
    const group = await lockedGroup(tx, actor, id);
    if (!can(actor, 'groups.manageMembers', group.ref)) throw forbidden();
    if (!group.row.active) throw groupInactive();
    if (leftAt > today) throw leftInFuture();

    const open = await findOpenMembership(tx, id, athleteId);
    if (!open) throw memberNotFound();
    if (leftAt < open.joinedAt) throw invalidLeftDate();

    // A stay removed on the day it started would break `left_at > joined_at`: it is an undo of a
    // wrong add, so the row is deleted instead of closed (M5-D16).
    const undone = leftAt === open.joinedAt;
    if (undone) {
      await deleteMembership(tx, open.id);
    } else {
      await closeMembership(tx, open.id, leftAt);
    }
    await recordAudit(tx, {
      actor,
      action: 'group.member_remove',
      entity: ENTITY,
      entityId: id,
      before: { athleteId, joinedAt: open.joinedAt, leftAt: null },
      after: undone
        ? { athleteId, joinedAt: open.joinedAt, undone: true }
        : { athleteId, joinedAt: open.joinedAt, leftAt },
      keyFields: ['athleteId', 'joinedAt'],
      ip: meta.ip,
    });
    return { athleteId, joinedAt: open.joinedAt, leftAt };
  });
}

// Suggestions (M5-D17)

/** The inclusive birth-date bounds of a category's ages in `referenceYear` (M4-D14). */
function birthDateRange(category: CategoryRow, referenceYear: number) {
  return {
    from: category.ageMax === null ? null : `${referenceYear - category.ageMax}-01-01`,
    to: category.ageMin === null ? null : `${referenceYear - category.ageMin}-12-31`,
  };
}

export async function suggestMembers(
  deps: GroupsDeps,
  actor: Actor,
  id: string,
): Promise<z.input<typeof suggestionListSchema>> {
  const group = await readableGroup(deps.db, actor, id);
  const referenceYear = localYear(deps.now());
  const [categories, recommended] = await Promise.all([
    activeCategories(deps.db),
    modalitiesOfGroups(deps.db, [id]),
  ]);
  // A hint left empty is ignored. A category hint that is no longer active matches nobody.
  const categoryId = group.row.recommendedCategoryId;
  const category = categoryId
    ? categories.find((candidate) => candidate.id === categoryId)
    : undefined;
  const rows = await suggestAthletes(deps.db, {
    groupId: id,
    levelId: group.row.recommendedLevelId,
    birthDate: category ? birthDateRange(category, referenceYear) : null,
    matchNothing: categoryId !== null && category === undefined,
    modalityIds: recommended.map((modality) => modality.id),
    limit: SUGGESTION_LIMIT,
  });
  return {
    athletes: rows.map((row) => ({
      athleteId: row.athleteId,
      fullName: row.fullName,
      category: categoryOf(row.birthDate, categories, referenceYear),
      technicalLevel: row.technicalLevel,
    })),
  };
}
