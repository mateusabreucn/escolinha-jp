import { can, type Actor, type Sex } from '@escolinha/shared';
import { asc, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import type { Db } from '../../db/client.js';
import {
  categories,
  disciplines,
  documentTypes,
  inventoryCategories,
  locations,
  modalities,
  technicalLevels,
} from '../../db/schema/index.js';
import {
  forbidden,
  HttpError,
  notFound,
  type ErrorResponse,
  errorBody,
} from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbTransaction } from '../auth/auth.repository.js';
import {
  activeCategories,
  countAthletesChangingCategory,
  countAthletesInRange,
  disciplineHasMarks,
  findModality,
  findRow,
  hasChildModalities,
  insertRow,
  inventoryCategoryNameExists,
  listRows,
  lockCatalog,
  lockDisciplineRow,
  nextInventoryCategorySortOrder,
  nextPosition,
  programmeDisciplines,
  updateRow,
  type CatalogTable,
  type CategoryRow,
  type DisciplineRow,
  type ModalityRow,
} from './catalogs.repository.js';
import type {
  createCategoryBodySchema,
  createDisciplineBodySchema,
  createDocumentTypeBodySchema,
  createInventoryCategoryBodySchema,
  createLocationBodySchema,
  createModalityBodySchema,
  createTechnicalLevelBodySchema,
  updateCategoryBodySchema,
  updateDisciplineBodySchema,
  updateDocumentTypeBodySchema,
  updateInventoryCategoryBodySchema,
  updateLocationBodySchema,
  updateModalityBodySchema,
  updateTechnicalLevelBodySchema,
} from './catalogs.schemas.js';

/** What the routes pass about the request: the client IP for the audit entry. */
export interface RequestMeta {
  ip: string | null;
}

const rangeOverlaps = () =>
  new HttpError(
    400,
    'overlapping_range',
    'A faixa de idade se sobrepõe a outra categoria ativa. Ajuste as idades e tente novamente.',
  );
const invalidRange = () =>
  new HttpError(400, 'invalid_range', 'A idade mínima não pode ser maior que a idade máxima.');
const invalidParent = () =>
  new HttpError(
    400,
    'invalid_parent',
    'Escolha uma modalidade principal. Uma modalidade só pode ter dois níveis.',
  );
const invalidModality = () =>
  new HttpError(400, 'invalid_modality', 'Escolha uma modalidade que exista.');
const invalidKind = () =>
  new HttpError(
    400,
    'invalid_kind',
    'Prova combinada é medida em pontos, e prova medida em pontos é combinada.',
  );
const distanceNotAllowed = () =>
  new HttpError(
    400,
    'distance_not_allowed',
    'A distância só vale para prova individual medida em tempo (corridas rasas).',
  );
const disciplineInUse = () =>
  new HttpError(
    409,
    'discipline_in_use',
    'Esta prova já tem marcas ou treinos ligados a ela. A medida, o critério, o tipo e a distância não podem mudar.',
  );

/** 409 with the number of active athletes the change would move to another category. */
export class ConfirmationRequired extends HttpError {
  constructor(readonly affectedAthletes: number) {
    super(
      409,
      'confirmation_required',
      affectedAthletes === 1
        ? 'Esta mudança altera a categoria de 1 atleta ativo. Confirme para salvar.'
        : `Esta mudança altera a categoria de ${affectedAthletes} atletas ativos. Confirme para salvar.`,
    );
  }

  override body(): ErrorResponse & { error: { affectedAthletes: number } } {
    const { error } = errorBody(this.code, this.message);
    return { error: { ...error, affectedAthletes: this.affectedAthletes } };
  }
}

/** The year whose birth years define the age (CBAt): the current one, in Brazil's time. */
export function referenceYear(now: Date = new Date()): number {
  const year = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
  }).format(now);
  return Number(year);
}

/** Permission actions checked by a catalog; defaults to `catalogs.read` / `catalogs.manage`. */
export interface CatalogPermissions {
  list: 'catalogs.read' | 'inventoryCategories.list';
  listInactive: 'catalogs.manage' | 'inventoryCategories.list';
  create: 'catalogs.manage' | 'inventoryCategories.create';
  update: 'catalogs.manage' | 'inventoryCategories.update';
  deactivate: 'catalogs.manage' | 'inventoryCategories.deactivate';
  reactivate: 'catalogs.manage' | 'inventoryCategories.reactivate';
}

const DEFAULT_CATALOG_PERMISSIONS: CatalogPermissions = {
  list: 'catalogs.read',
  listInactive: 'catalogs.manage',
  create: 'catalogs.manage',
  update: 'catalogs.manage',
  deactivate: 'catalogs.manage',
  reactivate: 'catalogs.manage',
};

/** One catalog: its table, and the rules that differ between catalogs. */
export interface CatalogDef<T extends CatalogTable, Create, Patch> {
  /** Audit entity: the table name. */
  entity: string;
  table: T;
  order: SQL[];
  /** Custom permission actions when this catalog is restricted beyond `catalogs.*` (e.g. M8 inventory). */
  permissions?: CatalogPermissions;
  /** Validates and returns the values to insert. */
  prepareCreate(tx: DbTransaction, input: Create): Promise<T['$inferInsert']>;
  /** Validates and returns only the columns to change. */
  preparePatch(
    tx: DbTransaction,
    current: T['$inferSelect'],
    input: Patch,
  ): Promise<Partial<T['$inferInsert']>>;
  /** Called before an active row is deactivated; `confirm` is the caller's `confirm: true`. */
  beforeDeactivate?(tx: DbTransaction, row: T['$inferSelect'], confirm: boolean): Promise<void>;
  /** Called before an inactive row is reactivated. */
  beforeReactivate?(tx: DbTransaction, row: T['$inferSelect']): Promise<void>;
}

/** The audit snapshot of a row: every column but the id. */
function snapshot(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'id'));
}

export interface CatalogService<Row, Create, Patch> {
  list(db: Db, actor: Actor, includeInactive: boolean): Promise<Row[]>;
  create(db: Db, actor: Actor, input: Create, meta: RequestMeta): Promise<Row>;
  update(db: Db, actor: Actor, id: string, input: Patch, meta: RequestMeta): Promise<Row>;
  deactivate(db: Db, actor: Actor, id: string, meta: RequestMeta, confirm?: boolean): Promise<Row>;
  reactivate(db: Db, actor: Actor, id: string, meta: RequestMeta): Promise<Row>;
}

const catalogNotFound = () => notFound('not_found', 'Registro não encontrado.');

/** The five operations every catalog has. Nothing is ever deleted (M4 spec §5). */
export function catalogService<T extends CatalogTable, Create, Patch>(
  def: CatalogDef<T, Create, Patch>,
): CatalogService<T['$inferSelect'], Create, Patch> {
  type Row = T['$inferSelect'];
  const perms = def.permissions ?? DEFAULT_CATALOG_PERMISSIONS;
  const audit = (
    actor: Actor,
    action: string,
    id: string,
    meta: RequestMeta,
    before?: Row,
    after?: Row,
  ) => ({
    actor,
    action: `catalog.${action}`,
    entity: def.entity,
    entityId: id,
    ip: meta.ip,
    before: before && snapshot(before),
    after: after && snapshot(after),
  });

  /** Locks the catalog, then reads the row: a missing id is a 404. */
  async function lockedRow(tx: DbTransaction, id: string): Promise<Row> {
    await lockCatalog(tx, def.entity);
    const row = await findRow(tx, def.table, id);
    if (!row) throw catalogNotFound();
    return row;
  }

  async function setActive(
    db: Db,
    actor: Actor,
    id: string,
    active: boolean,
    meta: RequestMeta,
    confirm = false,
  ): Promise<Row> {
    if (!can(actor, active ? perms.reactivate : perms.deactivate)) throw forbidden();
    return db.transaction(async (tx) => {
      const row = await lockedRow(tx, id);
      if (row.active === active) return row;
      if (active) await def.beforeReactivate?.(tx, row);
      else await def.beforeDeactivate?.(tx, row, confirm);
      const updated = await updateRow(tx, def.table, id, { active });
      await recordAudit(
        tx,
        audit(actor, active ? 'reactivate' : 'deactivate', id, meta, row, updated),
      );
      return updated;
    });
  }

  return {
    async list(db, actor, includeInactive) {
      if (!can(actor, perms.list)) throw forbidden();
      if (includeInactive && !can(actor, perms.listInactive)) throw forbidden();
      return listRows(db, def.table, def.order, includeInactive);
    },

    async create(db, actor, input, meta) {
      if (!can(actor, perms.create)) throw forbidden();
      return db.transaction(async (tx) => {
        await lockCatalog(tx, def.entity);
        const row = await insertRow(tx, def.table, await def.prepareCreate(tx, input));
        await recordAudit(tx, audit(actor, 'create', row.id, meta, undefined, row));
        return row;
      });
    },

    async update(db, actor, id, input, meta) {
      if (!can(actor, perms.update)) throw forbidden();
      return db.transaction(async (tx) => {
        const current = await lockedRow(tx, id);
        const values = await def.preparePatch(tx, current, input);
        const changed = Object.entries(values).some(
          ([key, value]) => (current as Record<string, unknown>)[key] !== value,
        );
        if (!changed) return current;
        const updated = await updateRow(tx, def.table, id, values);
        await recordAudit(tx, audit(actor, 'update', id, meta, current, updated));
        return updated;
      });
    },

    deactivate: (db, actor, id, meta, confirm) => setActive(db, actor, id, false, meta, confirm),
    reactivate: (db, actor, id, meta) => setActive(db, actor, id, true, meta),
  };
}

// Categories

type CreateCategory = z.output<typeof createCategoryBodySchema>;
type UpdateCategory = z.output<typeof updateCategoryBodySchema>;

const bound = (value: number | null | undefined, fallback: number | null) =>
  value === undefined ? fallback : value;

/** Two ranges overlap when each starts no later than the other ends; a null end is open. */
function overlaps(a: CategoryRow, b: { ageMin: number | null; ageMax: number | null }): boolean {
  const aMin = a.ageMin ?? -Infinity;
  const aMax = a.ageMax ?? Infinity;
  const bMin = b.ageMin ?? -Infinity;
  const bMax = b.ageMax ?? Infinity;
  return aMin <= bMax && bMin <= aMax;
}

async function assertRangeIsFree(
  tx: DbTransaction,
  range: { ageMin: number | null; ageMax: number | null },
  exceptId: string | null,
): Promise<void> {
  if (range.ageMin !== null && range.ageMax !== null && range.ageMin > range.ageMax) {
    throw invalidRange();
  }
  const others = await activeCategories(tx, exceptId);
  if (others.some((other) => overlaps(other, range))) throw rangeOverlaps();
}

const categoriesDef: CatalogDef<typeof categories, CreateCategory, UpdateCategory> = {
  entity: 'categories',
  table: categories,
  order: [asc(categories.position), asc(categories.name)],
  async prepareCreate(tx, input) {
    const range = { ageMin: input.ageMin ?? null, ageMax: input.ageMax ?? null };
    await assertRangeIsFree(tx, range, null);
    return {
      name: input.name,
      ...range,
      position: input.position ?? (await nextPosition(tx, categories)),
    };
  },
  async preparePatch(tx, current, input) {
    const range = {
      ageMin: bound(input.ageMin, current.ageMin),
      ageMax: bound(input.ageMax, current.ageMax),
    };
    const rangeChanged = range.ageMin !== current.ageMin || range.ageMax !== current.ageMax;
    if (rangeChanged) {
      if (current.active) await assertRangeIsFree(tx, range, current.id);
      else if (range.ageMin !== null && range.ageMax !== null && range.ageMin > range.ageMax) {
        throw invalidRange();
      }
      if (current.active && input.confirm !== true) {
        const affected = await countAthletesChangingCategory(tx, referenceYear(), current, range);
        if (affected > 0) throw new ConfirmationRequired(affected);
      }
    }
    return {
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.position === undefined ? {} : { position: input.position }),
      ...(rangeChanged ? range : {}),
    };
  },
  /** Deactivating takes the category away from the athletes in it: ask first (like a range edit). */
  async beforeDeactivate(tx, row, confirm) {
    if (confirm) return;
    const affected = await countAthletesInRange(tx, referenceYear(), row);
    if (affected > 0) throw new ConfirmationRequired(affected);
  },
  async beforeReactivate(tx, row) {
    await assertRangeIsFree(tx, row, row.id);
  },
};

export const categoriesService = catalogService(categoriesDef);

// Technical levels

export const technicalLevelsService = catalogService<
  typeof technicalLevels,
  z.output<typeof createTechnicalLevelBodySchema>,
  z.output<typeof updateTechnicalLevelBodySchema>
>({
  entity: 'technical_levels',
  table: technicalLevels,
  order: [asc(technicalLevels.position), asc(technicalLevels.name)],
  async prepareCreate(tx, input) {
    return {
      name: input.name,
      position: input.position ?? (await nextPosition(tx, technicalLevels)),
    };
  },
  preparePatch: (_tx, _current, input) =>
    Promise.resolve({
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.position === undefined ? {} : { position: input.position }),
    }),
});

// Modalities: a child's parent must be a top-level modality (two levels at most)

/** `parentId` must name an existing top-level modality other than `self`. */
async function assertValidParent(
  tx: DbTransaction,
  parentId: string,
  self: ModalityRow | null,
): Promise<void> {
  if (self && parentId === self.id) throw invalidParent();
  const parent = await findModality(tx, parentId);
  if (!parent || parent.parentId !== null) throw invalidParent();
  // A modality that already has children is a parent: it can't become a child itself.
  if (self && (await hasChildModalities(tx, self.id))) throw invalidParent();
}

export const modalitiesService = catalogService<
  typeof modalities,
  z.output<typeof createModalityBodySchema>,
  z.output<typeof updateModalityBodySchema>
>({
  entity: 'modalities',
  table: modalities,
  order: [asc(modalities.name)],
  async prepareCreate(tx, input) {
    const parentId = input.parentId ?? null;
    if (parentId !== null) await assertValidParent(tx, parentId, null);
    return { name: input.name, parentId };
  },
  async preparePatch(tx, current, input) {
    if (input.parentId !== undefined && input.parentId !== null) {
      await assertValidParent(tx, input.parentId, current);
    }
    return {
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.parentId === undefined ? {} : { parentId: input.parentId }),
    };
  },
});

// Disciplines

async function assertModalityExists(tx: DbTransaction, modalityId: string): Promise<void> {
  if (!(await findModality(tx, modalityId))) throw invalidModality();
}

/**
 * The database ties `combined` to the points measurement. Without an explicit kind it follows the
 * measurement, and any other kind (a relay) is left as it is.
 */
function kindFor(
  measurement: DisciplineRow['measurement'],
  current: DisciplineRow['kind'],
  chosen: DisciplineRow['kind'] | undefined,
): DisciplineRow['kind'] {
  if (chosen !== undefined) {
    if ((chosen === 'combined') !== (measurement === 'points')) throw invalidKind();
    return chosen;
  }
  if (measurement === 'points') return 'combined';
  return current === 'combined' ? 'individual' : current;
}

/**
 * The distance feeds the speed record, so only a flat run carries one (M7-D15): an individual
 * discipline measured in time.
 */
function assertDistanceFits(row: Pick<DisciplineRow, 'measurement' | 'kind' | 'distanceM'>) {
  if (row.distanceM !== null && (row.kind !== 'individual' || row.measurement !== 'time')) {
    throw distanceNotAllowed();
  }
}

/** What stored marks are read and ranked by: frozen once there are any (M7-D15). */
const MARK_RULES = ['measurement', 'better', 'kind', 'distanceM'] as const;

export const disciplinesService = catalogService<
  typeof disciplines,
  z.output<typeof createDisciplineBodySchema>,
  z.output<typeof updateDisciplineBodySchema>
>({
  entity: 'disciplines',
  table: disciplines,
  order: [asc(disciplines.name)],
  async prepareCreate(tx, input) {
    await assertModalityExists(tx, input.modalityId);
    const kind = kindFor(input.measurement, 'individual', input.kind);
    assertDistanceFits({ ...input, kind, distanceM: input.distanceM ?? null });
    return { ...input, kind };
  },
  async preparePatch(tx, current, input) {
    if (input.modalityId !== undefined) await assertModalityExists(tx, input.modalityId);
    const measurement = input.measurement ?? current.measurement;
    const values = {
      ...(input.modalityId === undefined ? {} : { modalityId: input.modalityId }),
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.measurement === undefined ? {} : { measurement }),
      ...(input.measurement === undefined && input.kind === undefined
        ? {}
        : { kind: kindFor(measurement, current.kind, input.kind) }),
      ...(input.better === undefined ? {} : { better: input.better }),
      ...(input.distanceM === undefined ? {} : { distanceM: input.distanceM }),
      ...(input.windMeasured === undefined ? {} : { windMeasured: input.windMeasured }),
    };
    // Checked only when the edit touches a rule of it, so a row from before still renames.
    if (
      values.measurement !== undefined ||
      values.kind !== undefined ||
      values.distanceM !== undefined
    ) {
      assertDistanceFits({ ...current, ...values });
    }
    if (MARK_RULES.some((key) => values[key] !== undefined && values[key] !== current[key])) {
      await lockDisciplineRow(tx, current.id);
      if (await disciplineHasMarks(tx, current.id)) throw disciplineInUse();
    }
    return values;
  },
});

/** The CBAt programme only suggests: an unknown category has none (M7-D15). */
export async function listProgramme(
  db: Db,
  actor: Actor,
  { categoryId, sex }: { categoryId: string; sex: Sex },
): Promise<DisciplineRow[]> {
  if (!can(actor, 'catalogs.read')) throw forbidden();
  return programmeDisciplines(db, categoryId, sex);
}

// Document types

export const documentTypesService = catalogService<
  typeof documentTypes,
  z.output<typeof createDocumentTypeBodySchema>,
  z.output<typeof updateDocumentTypeBodySchema>
>({
  entity: 'document_types',
  table: documentTypes,
  order: [asc(documentTypes.name)],
  prepareCreate: (_tx, input) =>
    Promise.resolve({
      name: input.name,
      requirement: input.requirement,
      minorsOnly: input.minorsOnly,
      validityMonths: input.validityMonths ?? null,
    }),
  preparePatch: (_tx, _current, input) =>
    Promise.resolve({
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.requirement === undefined ? {} : { requirement: input.requirement }),
      ...(input.minorsOnly === undefined ? {} : { minorsOnly: input.minorsOnly }),
      ...(input.validityMonths === undefined ? {} : { validityMonths: input.validityMonths }),
    }),
});

// Locations

export const locationsService = catalogService<
  typeof locations,
  z.output<typeof createLocationBodySchema>,
  z.output<typeof updateLocationBodySchema>
>({
  entity: 'locations',
  table: locations,
  order: [asc(locations.name)],
  prepareCreate: (_tx, input) =>
    Promise.resolve({ name: input.name, address: input.address ?? null }),
  preparePatch: (_tx, _current, input) =>
    Promise.resolve({
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.address === undefined ? {} : { address: input.address }),
    }),
});

// Inventory categories (M8-D22, M8 spec §4.1: staff only — coaches and family never)

const duplicateInventoryCategoryName = () =>
  new HttpError(409, 'duplicate_name', 'Já existe uma categoria de estoque com esse nome.');

export const inventoryCategoriesService = catalogService<
  typeof inventoryCategories,
  z.output<typeof createInventoryCategoryBodySchema>,
  z.output<typeof updateInventoryCategoryBodySchema>
>({
  entity: 'inventory_categories',
  table: inventoryCategories,
  order: [asc(inventoryCategories.sortOrder), asc(inventoryCategories.name)],
  permissions: {
    list: 'inventoryCategories.list',
    listInactive: 'inventoryCategories.list',
    create: 'inventoryCategories.create',
    update: 'inventoryCategories.update',
    deactivate: 'inventoryCategories.deactivate',
    reactivate: 'inventoryCategories.reactivate',
  },
  async prepareCreate(tx, input) {
    if (await inventoryCategoryNameExists(tx, input.name)) {
      throw duplicateInventoryCategoryName();
    }
    return {
      name: input.name,
      sortOrder: input.sortOrder ?? (await nextInventoryCategorySortOrder(tx)),
    };
  },
  async preparePatch(tx, current, input) {
    if (input.name !== undefined && input.name !== current.name) {
      if (await inventoryCategoryNameExists(tx, input.name, current.id)) {
        throw duplicateInventoryCategoryName();
      }
    }
    return {
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.sortOrder === undefined ? {} : { sortOrder: input.sortOrder }),
    };
  },
});
