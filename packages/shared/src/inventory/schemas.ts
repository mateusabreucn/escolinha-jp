import { z } from 'zod';
import { localDay } from '../dates/rio-verde-date.js';
import { optionalText, requiredText } from '../trainings/content.js';
import { STOCK_MOVEMENT_KINDS, STOCK_MOVEMENT_REASONS } from './labels.js';

export const INVENTORY_ITEM_NAME_MAX_LENGTH = 120;
export const INVENTORY_ITEM_DESCRIPTION_MAX_LENGTH = 500;
export const INVENTORY_VARIANT_LABEL_MAX_LENGTH = 40;
export const INVENTORY_MAX_VARIANTS_PER_ITEM = 50;
export const INVENTORY_MAX_QUANTITY = 100_000;
export const STOCK_MOVEMENT_NOTE_MAX_LENGTH = 200;
export const LOAN_MIN_QUANTITY = 1;
export const LOAN_MAX_QUANTITY = 20;
export const LOAN_NOTE_MAX_LENGTH = 200;

const nonNegativeInt = z
  .number()
  .int('Informe um número inteiro.')
  .min(0, 'O valor não pode ser negativo.')
  .max(INVENTORY_MAX_QUANTITY, 'O valor máximo permitido é 100.000.');

const loanQuantity = z
  .number()
  .int('A quantidade deve ser um número inteiro.')
  .min(LOAN_MIN_QUANTITY, `A quantidade deve ser pelo menos ${LOAN_MIN_QUANTITY}.`)
  .max(LOAN_MAX_QUANTITY, `A quantidade máxima é ${LOAN_MAX_QUANTITY}.`);

const requiredLostNote = z
  .string('Informe uma observação sobre a perda.')
  .trim()
  .min(1, 'Informe uma observação sobre a perda.')
  .max(LOAN_NOTE_MAX_LENGTH, `A observação deve ter no máximo ${LOAN_NOTE_MAX_LENGTH} caracteres.`)
  .refine((value) => !value.includes('\u0000'), 'A observação não pode conter caractere nulo.');

/** Variant payload for `POST /inventory/items` and `POST /inventory/items/:id/variants` (M8-D16). */
export const inventoryVariantCreateSchema = z.object({
  label: requiredText(INVENTORY_VARIANT_LABEL_MAX_LENGTH),
  quantity: nonNegativeInt.default(0),
  minQuantity: nonNegativeInt.default(0),
});
export type InventoryVariantCreate = z.output<typeof inventoryVariantCreateSchema>;
export type InventoryVariantCreateInput = z.input<typeof inventoryVariantCreateSchema>;

/** The body of `PATCH /inventory/variants/:id` (M8-D16): quantity changes only through movements. */
export const inventoryVariantUpdateSchema = z
  .object({
    label: requiredText(INVENTORY_VARIANT_LABEL_MAX_LENGTH).optional(),
    minQuantity: nonNegativeInt.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo.' });
export type InventoryVariantUpdate = z.output<typeof inventoryVariantUpdateSchema>;

/** The body of `POST /inventory/items` (M8-D16): item with at least one distinct variant. */
export const inventoryItemCreateSchema = z.object({
  categoryId: z.uuid(),
  name: requiredText(INVENTORY_ITEM_NAME_MAX_LENGTH),
  description: optionalText(INVENTORY_ITEM_DESCRIPTION_MAX_LENGTH),
  loanable: z.boolean().default(false),
  variants: z
    .array(inventoryVariantCreateSchema)
    .min(1, 'Adicione ao menos uma variação.')
    .max(
      INVENTORY_MAX_VARIANTS_PER_ITEM,
      `Um item pode ter no máximo ${INVENTORY_MAX_VARIANTS_PER_ITEM} variações.`,
    )
    .superRefine((variants, ctx) => {
      const seen = new Set<string>();
      variants.forEach((variant, index) => {
        if (seen.has(variant.label)) {
          ctx.addIssue({
            code: 'custom',
            path: [index, 'label'],
            message: 'As variações não podem ter o mesmo rótulo.',
          });
        }
        seen.add(variant.label);
      });
    }),
});
export type InventoryItemCreate = z.output<typeof inventoryItemCreateSchema>;
export type InventoryItemCreateInput = z.input<typeof inventoryItemCreateSchema>;

/** The body of `PATCH /inventory/items/:id` (M8-D16): only what changes; `null` clears description. */
export const inventoryItemUpdateSchema = z
  .object({
    categoryId: z.uuid().optional(),
    name: requiredText(INVENTORY_ITEM_NAME_MAX_LENGTH).optional(),
    description: optionalText(INVENTORY_ITEM_DESCRIPTION_MAX_LENGTH),
    loanable: z.boolean().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo.' });
export type InventoryItemUpdate = z.output<typeof inventoryItemUpdateSchema>;

/**
 * The body of `POST /inventory/variants/:id/movements` (M8-D17). Validates shape, field limits,
 * and basic quantity sign only; rules with their own M8 error codes (`loan_route_only`,
 * `reason_not_allowed`, `note_required`) live in `movementAllowed`.
 */
export const stockMovementBodySchema = z
  .object({
    kind: z.enum(STOCK_MOVEMENT_KINDS),
    reason: z.enum(STOCK_MOVEMENT_REASONS),
    quantity: z
      .number()
      .int('A quantidade deve ser um número inteiro.')
      .min(-INVENTORY_MAX_QUANTITY, 'A quantidade deve estar entre -100.000 e 100.000.')
      .max(INVENTORY_MAX_QUANTITY, 'A quantidade deve estar entre -100.000 e 100.000.')
      .refine((n) => n !== 0, 'A quantidade não pode ser zero.'),
    note: optionalText(STOCK_MOVEMENT_NOTE_MAX_LENGTH),
  })
  .superRefine((data, ctx) => {
    if (data.kind !== 'adjustment' && data.quantity < 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['quantity'],
        message: 'A quantidade deve ser maior que zero.',
      });
    }
  });
export type StockMovementBody = z.output<typeof stockMovementBodySchema>;

/**
 * The body of `POST /loans` (M8-D18). Accepts an injectable clock so tests do not depend on the
 * wall clock; `lentOn` may only be today or a past day in Rio Verde (`America/Sao_Paulo`).
 */
export function createLoanCreateBodySchema(now: () => Date = () => new Date()) {
  return z.object({
    athleteId: z.uuid(),
    variantId: z.uuid(),
    quantity: loanQuantity,
    lentOn: z.iso
      .date()
      .refine((value) => value <= localDay(now()), 'A data do empréstimo não pode estar no futuro.')
      .nullish(),
    note: optionalText(LOAN_NOTE_MAX_LENGTH),
  });
}

export const loanCreateBodySchema = createLoanCreateBodySchema();
export type LoanCreateBody = z.output<typeof loanCreateBodySchema>;

/** The body of `POST /loans/:id/return` (M8-D18). */
export const loanReturnBodySchema = z.object({
  quantity: loanQuantity,
});
export type LoanReturnBody = z.output<typeof loanReturnBodySchema>;

/** The body of `POST /loans/:id/lost` (M8-D18): requires a trimmed note (1–200 chars). */
export const loanLostBodySchema = z.object({
  quantity: loanQuantity,
  note: requiredLostNote,
});
export type LoanLostBody = z.output<typeof loanLostBodySchema>;
