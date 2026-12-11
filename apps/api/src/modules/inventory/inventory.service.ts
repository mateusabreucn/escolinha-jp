import {
  can,
  INVENTORY_MAX_VARIANTS_PER_ITEM,
  inventoryErrorLabel,
  type Actor,
  type InventoryItemCreate,
  type InventoryItemUpdate,
  type InventoryVariantCreate,
  type InventoryVariantUpdate,
} from '@escolinha/shared';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { RequestMeta } from '../catalogs/catalogs.service.js';
import {
  countItemVariants,
  deleteItemAndVariants,
  deleteVariant,
  findCategoryById,
  findItemWithVariants,
  findVariantById,
  insertItem,
  insertVariant,
  itemHasMovements,
  listItemsWithVariants,
  lockItemRow,
  lockItemVariants,
  lockVariantRow,
  updateItem,
  updateVariant,
  variantHasMovements,
  type InventoryItemRow,
  type InventoryItemWithVariants,
  type InventoryVariantRow,
} from './inventory.repository.js';
import type { InventoryItemDto, InventoryVariantDto } from './inventory.schemas.js';
import { recordMovement } from './record-movement.js';

const ITEM_NAME_UNIQUE = 'inventory_items_category_name_active_unique';
const VARIANT_LABEL_UNIQUE = 'inventory_variants_item_label_unique';

function isUniqueViolation(error: unknown, constraint: string): boolean {
  const cause = (error as { cause?: { code?: unknown; constraint_name?: unknown } } | null)?.cause;
  return cause?.code === '23505' && cause.constraint_name === constraint;
}

const categoryNotFound = () => notFound('not_found', 'Categoria de estoque não encontrada.');
const itemNotFound = () => notFound('not_found', 'Item de estoque não encontrado.');
const variantNotFound = () => notFound('not_found', 'Variação não encontrada.');
const inactiveCategory = () =>
  new HttpError(409, 'inactive_category', inventoryErrorLabel('inactive_category'));
const duplicateItemName = () =>
  new HttpError(
    409,
    'duplicate_item_name',
    'Já existe um item ativo com esse nome nesta categoria.',
  );
const duplicateVariantLabel = () =>
  new HttpError(
    409,
    'duplicate_variant_label',
    'Já existe uma variação com esse rótulo neste item.',
  );
const hasMovements = () =>
  new HttpError(409, 'has_movements', inventoryErrorLabel('has_movements'));
const lastVariant = () => new HttpError(409, 'last_variant', inventoryErrorLabel('last_variant'));
const tooManyVariants = () =>
  new HttpError(
    400,
    'too_many_variants',
    `Um item pode ter no máximo ${INVENTORY_MAX_VARIANTS_PER_ITEM} variações.`,
  );

function toVariantDto(row: InventoryVariantRow): InventoryVariantDto {
  return {
    id: row.id,
    itemId: row.itemId,
    label: row.label,
    quantity: row.quantity,
    minQuantity: row.minQuantity,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toItemDto(row: InventoryItemWithVariants): InventoryItemDto {
  return {
    id: row.id,
    categoryId: row.categoryId,
    categoryName: row.categoryName,
    name: row.name,
    description: row.description,
    loanable: row.loanable,
    active: row.active,
    variants: row.variants.map(toVariantDto),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function itemAuditSnapshot(row: InventoryItemRow): Record<string, unknown> {
  return {
    categoryId: row.categoryId,
    name: row.name,
    description: row.description,
    loanable: row.loanable,
    active: row.active,
  };
}

function variantAuditSnapshot(row: InventoryVariantRow): Record<string, unknown> {
  return {
    itemId: row.itemId,
    label: row.label,
    minQuantity: row.minQuantity,
    active: row.active,
  };
}

export async function listInventoryItems(
  db: Db,
  actor: Actor,
  query: { categoryId?: string; active: 'true' | 'false' | 'all' },
): Promise<InventoryItemDto[]> {
  if (!can(actor, 'inventoryItems.list')) throw forbidden();
  const active = query.active === 'all' ? undefined : query.active === 'true';
  const rows = await listItemsWithVariants(db, {
    ...(query.categoryId === undefined ? {} : { categoryId: query.categoryId }),
    ...(active === undefined ? {} : { active }),
  });
  return rows.map(toItemDto);
}

export async function getInventoryItem(
  db: Db,
  actor: Actor,
  id: string,
): Promise<InventoryItemDto> {
  if (!can(actor, 'inventoryItems.read')) throw forbidden();
  const item = await findItemWithVariants(db, id);
  if (!item) throw itemNotFound();
  return toItemDto(item);
}

export async function createInventoryItem(
  db: Db,
  actor: Actor,
  input: InventoryItemCreate,
  meta: RequestMeta,
): Promise<InventoryItemDto> {
  if (!can(actor, 'inventoryItems.create')) throw forbidden();

  return db.transaction(async (tx) => {
    const category = await findCategoryById(tx, input.categoryId);
    if (!category) throw categoryNotFound();
    if (!category.active) throw inactiveCategory();

    let item: InventoryItemRow;
    try {
      item = await insertItem(tx, {
        categoryId: input.categoryId,
        name: input.name,
        description: input.description ?? null,
        loanable: input.loanable,
      });
    } catch (error) {
      if (isUniqueViolation(error, ITEM_NAME_UNIQUE)) throw duplicateItemName();
      throw error;
    }

    const createdVariants: InventoryVariantRow[] = [];
    for (const v of input.variants) {
      let variant: InventoryVariantRow;
      try {
        variant = await insertVariant(tx, {
          itemId: item.id,
          label: v.label,
          minQuantity: v.minQuantity,
        });
      } catch (error) {
        if (isUniqueViolation(error, VARIANT_LABEL_UNIQUE)) throw duplicateVariantLabel();
        throw error;
      }

      if (v.quantity > 0) {
        const { quantityAfter } = await recordMovement(tx, {
          variantId: variant.id,
          kind: 'in',
          reason: 'initial_count',
          delta: v.quantity,
          createdBy: actor.userId,
        });
        variant = { ...variant, quantity: quantityAfter };
      }
      createdVariants.push(variant);
    }

    await recordAudit(tx, {
      actor,
      action: 'inventory_item.create',
      entity: 'inventory_item',
      entityId: item.id,
      after: itemAuditSnapshot(item),
      ip: meta.ip,
    });

    createdVariants.sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
    return toItemDto({ ...item, categoryName: category.name, variants: createdVariants });
  });
}

export async function updateInventoryItem(
  db: Db,
  actor: Actor,
  id: string,
  input: InventoryItemUpdate,
  meta: RequestMeta,
): Promise<InventoryItemDto> {
  if (!can(actor, 'inventoryItems.update')) throw forbidden();

  return db.transaction(async (tx) => {
    const current = await lockItemRow(tx, id);
    if (!current) throw itemNotFound();

    if (input.categoryId !== undefined && input.categoryId !== current.categoryId) {
      const category = await findCategoryById(tx, input.categoryId);
      if (!category) throw categoryNotFound();
      if (!category.active) throw inactiveCategory();
    }

    const patch: Parameters<typeof updateItem>[2] = {
      ...(input.categoryId === undefined ? {} : { categoryId: input.categoryId }),
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.description === undefined ? {} : { description: input.description }),
      ...(input.loanable === undefined ? {} : { loanable: input.loanable }),
    };

    const changed = Object.entries(patch).some(
      ([key, value]) => (current as Record<string, unknown>)[key] !== value,
    );

    if (changed) {
      let updated: InventoryItemRow;
      try {
        updated = await updateItem(tx, id, patch);
      } catch (error) {
        if (isUniqueViolation(error, ITEM_NAME_UNIQUE)) throw duplicateItemName();
        throw error;
      }

      await recordAudit(tx, {
        actor,
        action: 'inventory_item.update',
        entity: 'inventory_item',
        entityId: id,
        before: itemAuditSnapshot(current),
        after: itemAuditSnapshot(updated),
        ip: meta.ip,
      });
    }

    const full = await findItemWithVariants(tx, id);
    if (!full) throw itemNotFound();
    return toItemDto(full);
  });
}

export async function setInventoryItemActive(
  db: Db,
  actor: Actor,
  id: string,
  active: boolean,
  meta: RequestMeta,
): Promise<InventoryItemDto> {
  if (!can(actor, active ? 'inventoryItems.reactivate' : 'inventoryItems.deactivate')) {
    throw forbidden();
  }

  return db.transaction(async (tx) => {
    const current = await lockItemRow(tx, id);
    if (!current) throw itemNotFound();

    if (current.active !== active) {
      if (active) {
        const category = await findCategoryById(tx, current.categoryId);
        if (!category || !category.active) throw inactiveCategory();
      }

      let updated: InventoryItemRow;
      try {
        updated = await updateItem(tx, id, { active });
      } catch (error) {
        if (isUniqueViolation(error, ITEM_NAME_UNIQUE)) throw duplicateItemName();
        throw error;
      }

      await recordAudit(tx, {
        actor,
        action: active ? 'inventory_item.reactivate' : 'inventory_item.deactivate',
        entity: 'inventory_item',
        entityId: id,
        before: itemAuditSnapshot(current),
        after: itemAuditSnapshot(updated),
        ip: meta.ip,
      });
    }

    const full = await findItemWithVariants(tx, id);
    if (!full) throw itemNotFound();
    return toItemDto(full);
  });
}

export async function deleteInventoryItem(
  db: Db,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  if (!can(actor, 'inventoryItems.delete')) throw forbidden();

  await db.transaction(async (tx) => {
    const current = await lockItemRow(tx, id);
    if (!current) throw itemNotFound();

    // Lock all variant rows before checking movements so a concurrent movement commits first
    // and this delete returns 409 has_movements instead of racing into an FK violation.
    await lockItemVariants(tx, id);

    if (await itemHasMovements(tx, id)) throw hasMovements();

    await deleteItemAndVariants(tx, id);
    await recordAudit(tx, {
      actor,
      action: 'inventory_item.delete',
      entity: 'inventory_item',
      entityId: id,
      before: itemAuditSnapshot(current),
      ip: meta.ip,
    });
  });
}

export async function createInventoryVariant(
  db: Db,
  actor: Actor,
  itemId: string,
  input: InventoryVariantCreate,
  meta: RequestMeta,
): Promise<InventoryVariantDto> {
  if (!can(actor, 'inventoryVariants.create')) throw forbidden();

  return db.transaction(async (tx) => {
    const item = await lockItemRow(tx, itemId);
    if (!item) throw itemNotFound();

    const currentCount = await countItemVariants(tx, itemId);
    if (currentCount >= INVENTORY_MAX_VARIANTS_PER_ITEM) throw tooManyVariants();

    let variant: InventoryVariantRow;
    try {
      variant = await insertVariant(tx, {
        itemId,
        label: input.label,
        minQuantity: input.minQuantity,
      });
    } catch (error) {
      if (isUniqueViolation(error, VARIANT_LABEL_UNIQUE)) throw duplicateVariantLabel();
      throw error;
    }

    if (input.quantity > 0) {
      const { quantityAfter } = await recordMovement(tx, {
        variantId: variant.id,
        kind: 'in',
        reason: 'initial_count',
        delta: input.quantity,
        createdBy: actor.userId,
      });
      variant = { ...variant, quantity: quantityAfter };
    }

    await recordAudit(tx, {
      actor,
      action: 'inventory_variant.create',
      entity: 'inventory_variant',
      entityId: variant.id,
      after: variantAuditSnapshot(variant),
      ip: meta.ip,
    });

    return toVariantDto(variant);
  });
}

export async function updateInventoryVariant(
  db: Db,
  actor: Actor,
  id: string,
  input: InventoryVariantUpdate,
  meta: RequestMeta,
): Promise<InventoryVariantDto> {
  if (!can(actor, 'inventoryVariants.update')) throw forbidden();

  return db.transaction(async (tx) => {
    const current = await findVariantById(tx, id);
    if (!current) throw variantNotFound();

    const patch: { label?: string; minQuantity?: number } = {
      ...(input.label === undefined ? {} : { label: input.label }),
      ...(input.minQuantity === undefined ? {} : { minQuantity: input.minQuantity }),
    };

    const changed = Object.entries(patch).some(
      ([key, value]) => (current as Record<string, unknown>)[key] !== value,
    );
    if (!changed) return toVariantDto(current);

    let updated: InventoryVariantRow;
    try {
      updated = await updateVariant(tx, id, patch);
    } catch (error) {
      if (isUniqueViolation(error, VARIANT_LABEL_UNIQUE)) throw duplicateVariantLabel();
      throw error;
    }

    await recordAudit(tx, {
      actor,
      action: 'inventory_variant.update',
      entity: 'inventory_variant',
      entityId: id,
      before: variantAuditSnapshot(current),
      after: variantAuditSnapshot(updated),
      ip: meta.ip,
    });

    return toVariantDto(updated);
  });
}

export async function setInventoryVariantActive(
  db: Db,
  actor: Actor,
  id: string,
  active: boolean,
  meta: RequestMeta,
): Promise<InventoryVariantDto> {
  if (!can(actor, active ? 'inventoryVariants.reactivate' : 'inventoryVariants.deactivate')) {
    throw forbidden();
  }

  return db.transaction(async (tx) => {
    const current = await findVariantById(tx, id);
    if (!current) throw variantNotFound();
    if (current.active === active) return toVariantDto(current);

    const updated = await updateVariant(tx, id, { active });
    await recordAudit(tx, {
      actor,
      action: active ? 'inventory_variant.reactivate' : 'inventory_variant.deactivate',
      entity: 'inventory_variant',
      entityId: id,
      before: variantAuditSnapshot(current),
      after: variantAuditSnapshot(updated),
      ip: meta.ip,
    });

    return toVariantDto(updated);
  });
}

export async function deleteInventoryVariant(
  db: Db,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  if (!can(actor, 'inventoryVariants.delete')) throw forbidden();

  await db.transaction(async (tx) => {
    const initial = await findVariantById(tx, id);
    if (!initial) throw variantNotFound();

    await lockItemRow(tx, initial.itemId);
    // Lock and re-read the variant after the item lock so a concurrent movement commits first
    // and this delete returns 409 has_movements instead of racing into an FK violation.
    const current = await lockVariantRow(tx, id);
    if (!current) throw variantNotFound();

    const total = await countItemVariants(tx, current.itemId);
    if (total <= 1) throw lastVariant();

    if (await variantHasMovements(tx, id)) throw hasMovements();

    await deleteVariant(tx, id);
    await recordAudit(tx, {
      actor,
      action: 'inventory_variant.delete',
      entity: 'inventory_variant',
      entityId: id,
      before: variantAuditSnapshot(current),
      ip: meta.ip,
    });
  });
}
