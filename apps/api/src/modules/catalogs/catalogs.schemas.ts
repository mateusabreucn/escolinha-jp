import { DISCIPLINE_KINDS, MEASUREMENTS, SEXES } from '@escolinha/shared';
import { z } from 'zod';
import { noNul } from '../../http/schemas.js';

const nameSchema = noNul(z.string().trim().min(1).max(120));
const addressSchema = noNul(z.string().trim().min(1).max(300));
const positionSchema = z.int().min(0).max(10_000);
/** Ages are whole years in the reference year (CBAt); `null` leaves that end open. */
const ageSchema = z.int().min(0).max(120);

export const BETTER_DIRECTIONS = ['lower', 'higher'] as const;
export const DOCUMENT_REQUIREMENTS = ['enrollment', 'competition', 'optional'] as const;

export const catalogIdParamsSchema = z.object({ id: z.uuid() });

/** Any session lists; the inactive rows are a management view (checked in the service). */
export const catalogListQuerySchema = z.object({
  includeInactive: z.enum(['true', 'false']).optional(),
});

// Categories

export const categorySchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    ageMin: z.number().int().nullable(),
    ageMax: z.number().int().nullable(),
    position: z.number().int(),
    active: z.boolean(),
  })
  .meta({ id: 'CatalogCategory' });

export const createCategoryBodySchema = z.object({
  name: nameSchema,
  ageMin: ageSchema.nullable().optional(),
  ageMax: ageSchema.nullable().optional(),
  /** Defaults to after the last one. */
  position: positionSchema.optional(),
});

export const updateCategoryBodySchema = z.object({
  name: nameSchema.optional(),
  ageMin: ageSchema.nullable().optional(),
  ageMax: ageSchema.nullable().optional(),
  position: positionSchema.optional(),
  /** Needed to save a range change that moves active athletes to another category. */
  confirm: z.boolean().optional(),
});

/** Deactivating a category asks for confirmation when active athletes are in it. */
export const deactivateCategoryBodySchema = z.object({ confirm: z.boolean().optional() }).nullish();

/** The shared error body plus the number of active athletes whose category would change. */
export const confirmationRequiredSchema = z
  .object({
    error: z.object({
      code: z.string(),
      message: z.string(),
      affectedAthletes: z.number().int(),
    }),
  })
  .meta({ id: 'ConfirmationRequiredResponse' });

// Technical levels

export const technicalLevelSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    position: z.number().int(),
    active: z.boolean(),
  })
  .meta({ id: 'CatalogTechnicalLevel' });

export const createTechnicalLevelBodySchema = z.object({
  name: nameSchema,
  /** Defaults to after the last one. */
  position: positionSchema.optional(),
});

export const updateTechnicalLevelBodySchema = z.object({
  name: nameSchema.optional(),
  position: positionSchema.optional(),
});

// Modalities (two levels at most)

export const modalitySchema = z
  .object({
    id: z.uuid(),
    parentId: z.uuid().nullable(),
    name: z.string(),
    active: z.boolean(),
  })
  .meta({ id: 'CatalogModality' });

export const createModalityBodySchema = z.object({
  name: nameSchema,
  /** A top-level modality; omit or null for a top-level one. */
  parentId: z.uuid().nullable().optional(),
});

export const updateModalityBodySchema = z.object({
  name: nameSchema.optional(),
  parentId: z.uuid().nullable().optional(),
});

// Disciplines

export const disciplineSchema = z
  .object({
    id: z.uuid(),
    modalityId: z.uuid(),
    name: z.string(),
    measurement: z.enum(MEASUREMENTS),
    better: z.enum(BETTER_DIRECTIONS),
    /** Stable key of the seeded disciplines; null for the ones management creates. Read only. */
    code: z.string().nullable(),
    kind: z.enum(DISCIPLINE_KINDS),
    /** Flat runs only, in metres: used for speed. */
    distanceM: z.number().int().nullable(),
    windMeasured: z.boolean(),
    /** In the CBAt programme (N12). Read only. */
    official: z.boolean(),
    active: z.boolean(),
  })
  .meta({ id: 'CatalogDiscipline' });

const distanceMSchema = z.int().min(1).max(1_000_000);

export const createDisciplineBodySchema = z.object({
  modalityId: z.uuid(),
  name: nameSchema,
  measurement: z.enum(MEASUREMENTS),
  better: z.enum(BETTER_DIRECTIONS),
  /** Defaults to `combined` for points and `individual` otherwise. */
  kind: z.enum(DISCIPLINE_KINDS).optional(),
  distanceM: distanceMSchema.nullable().optional(),
  windMeasured: z.boolean().optional(),
});

export const updateDisciplineBodySchema = z.object({
  modalityId: z.uuid().optional(),
  name: nameSchema.optional(),
  measurement: z.enum(MEASUREMENTS).optional(),
  better: z.enum(BETTER_DIRECTIONS).optional(),
  kind: z.enum(DISCIPLINE_KINDS).optional(),
  distanceM: distanceMSchema.nullable().optional(),
  windMeasured: z.boolean().optional(),
});

/** The CBAt programme of one category and sex. */
export const programmeQuerySchema = z.object({
  categoryId: z.uuid(),
  sex: z.enum(SEXES),
});

// Document types

export const documentTypeSchema = z
  .object({
    id: z.uuid(),
    /** Stable key of the seeded types; null for the ones management creates. Read only. */
    code: z.string().nullable(),
    name: z.string(),
    requirement: z.enum(DOCUMENT_REQUIREMENTS),
    minorsOnly: z.boolean(),
    validityMonths: z.number().int().nullable(),
    active: z.boolean(),
  })
  .meta({ id: 'CatalogDocumentType' });

const validityMonthsSchema = z.int().min(1).max(600);

export const createDocumentTypeBodySchema = z.object({
  name: nameSchema,
  requirement: z.enum(DOCUMENT_REQUIREMENTS),
  minorsOnly: z.boolean().default(false),
  /** Null or omitted: never expires. */
  validityMonths: validityMonthsSchema.nullable().optional(),
});

export const updateDocumentTypeBodySchema = z.object({
  name: nameSchema.optional(),
  requirement: z.enum(DOCUMENT_REQUIREMENTS).optional(),
  minorsOnly: z.boolean().optional(),
  validityMonths: validityMonthsSchema.nullable().optional(),
});

// Locations

export const locationSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    address: z.string().nullable(),
    active: z.boolean(),
  })
  .meta({ id: 'CatalogLocation' });

export const createLocationBodySchema = z.object({
  name: nameSchema,
  address: addressSchema.nullable().optional(),
});

export const updateLocationBodySchema = z.object({
  name: nameSchema.optional(),
  address: addressSchema.nullable().optional(),
});

// Inventory categories (M8-D22)

const inventoryCategoryNameSchema = noNul(z.string().trim().min(1).max(80));

export const inventoryCategorySchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    sortOrder: z.number().int(),
    active: z.boolean(),
  })
  .meta({ id: 'CatalogInventoryCategory' });

export const createInventoryCategoryBodySchema = z.object({
  name: inventoryCategoryNameSchema,
  /** Defaults to after the last one. */
  sortOrder: positionSchema.optional(),
});

export const updateInventoryCategoryBodySchema = z.object({
  name: inventoryCategoryNameSchema.optional(),
  sortOrder: positionSchema.optional(),
});
