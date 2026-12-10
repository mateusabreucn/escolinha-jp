import { describe, expect, it } from 'vitest';
import {
  INVENTORY_ITEM_DESCRIPTION_MAX_LENGTH,
  INVENTORY_ITEM_NAME_MAX_LENGTH,
  INVENTORY_VARIANT_LABEL_MAX_LENGTH,
  LOAN_MAX_QUANTITY,
  LOAN_NOTE_MAX_LENGTH,
  STOCK_MOVEMENT_NOTE_MAX_LENGTH,
  inventoryItemCreateSchema,
  inventoryItemUpdateSchema,
  inventoryVariantCreateSchema,
  inventoryVariantUpdateSchema,
  loanCreateBodySchema,
  loanLostBodySchema,
  loanReturnBodySchema,
  stockMovementBodySchema,
} from './schemas.js';

const CATEGORY_ID = '11111111-1111-4111-8111-111111111111';
const ATHLETE_ID = '22222222-2222-4222-8222-222222222222';
const VARIANT_ID = '33333333-3333-4333-8333-333333333333';

describe('inventoryVariantCreateSchema and inventoryVariantUpdateSchema (M8-D16)', () => {
  it('defaults quantity and minQuantity to 0', () => {
    const parsed = inventoryVariantCreateSchema.parse({ label: 'M' });
    expect(parsed).toEqual({ label: 'M', quantity: 0, minQuantity: 0 });
  });

  it('accepts opening quantity and minimum', () => {
    const parsed = inventoryVariantCreateSchema.parse({
      label: '10 anos',
      quantity: 12,
      minQuantity: 5,
    });
    expect(parsed).toEqual({ label: '10 anos', quantity: 12, minQuantity: 5 });
  });

  it('rejects empty label, label over 40 chars, negative quantity or negative minQuantity', () => {
    expect(inventoryVariantCreateSchema.safeParse({ label: '   ' }).success).toBe(false);
    expect(
      inventoryVariantCreateSchema.safeParse({
        label: 'a'.repeat(INVENTORY_VARIANT_LABEL_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
    expect(inventoryVariantCreateSchema.safeParse({ label: 'P', quantity: -1 }).success).toBe(
      false,
    );
    expect(inventoryVariantCreateSchema.safeParse({ label: 'P', minQuantity: -1 }).success).toBe(
      false,
    );
    expect(inventoryVariantCreateSchema.safeParse({ label: 'P', quantity: 1.5 }).success).toBe(
      false,
    );
  });

  it('requires at least one field on variant update and allows label or minQuantity', () => {
    expect(inventoryVariantUpdateSchema.safeParse({}).success).toBe(false);
    expect(inventoryVariantUpdateSchema.parse({ label: 'G' })).toEqual({ label: 'G' });
    expect(inventoryVariantUpdateSchema.parse({ minQuantity: 3 })).toEqual({ minQuantity: 3 });
    expect(inventoryVariantUpdateSchema.safeParse({ minQuantity: -1 }).success).toBe(false);
  });
});

describe('inventoryItemCreateSchema and inventoryItemUpdateSchema (M8-D16)', () => {
  it('accepts a valid item with at least one variant and defaults loanable to false', () => {
    const parsed = inventoryItemCreateSchema.parse({
      categoryId: CATEGORY_ID,
      name: 'Camiseta oficial',
      variants: [{ label: 'P', quantity: 10, minQuantity: 3 }],
    });
    expect(parsed.loanable).toBe(false);
    expect(parsed.variants).toHaveLength(1);
  });

  it('rejects items with no variants or duplicate variant labels', () => {
    expect(
      inventoryItemCreateSchema.safeParse({
        categoryId: CATEGORY_ID,
        name: 'Cones',
        variants: [],
      }).success,
    ).toBe(false);

    expect(
      inventoryItemCreateSchema.safeParse({
        categoryId: CATEGORY_ID,
        name: 'Camiseta oficial',
        variants: [{ label: 'P' }, { label: ' P ' }],
      }).success,
    ).toBe(false);
  });

  it('enforces name (1..120) and description (<= 500) limits', () => {
    expect(
      inventoryItemCreateSchema.safeParse({
        categoryId: CATEGORY_ID,
        name: 'a'.repeat(INVENTORY_ITEM_NAME_MAX_LENGTH + 1),
        variants: [{ label: 'Único' }],
      }).success,
    ).toBe(false);

    expect(
      inventoryItemCreateSchema.safeParse({
        categoryId: CATEGORY_ID,
        name: 'Camiseta',
        description: 'a'.repeat(INVENTORY_ITEM_DESCRIPTION_MAX_LENGTH + 1),
        variants: [{ label: 'Único' }],
      }).success,
    ).toBe(false);
  });

  it('allows partial item updates and rejects an empty update body', () => {
    expect(inventoryItemUpdateSchema.safeParse({}).success).toBe(false);
    expect(inventoryItemUpdateSchema.parse({ name: 'Novo nome' })).toEqual({ name: 'Novo nome' });
    expect(inventoryItemUpdateSchema.parse({ description: null, loanable: true })).toEqual({
      description: null,
      loanable: true,
    });
  });
});

describe('stockMovementBodySchema (M8-D17)', () => {
  it('accepts valid in, out, and positive or negative adjustment bodies', () => {
    expect(
      stockMovementBodySchema.parse({ kind: 'in', reason: 'purchase', quantity: 5 }),
    ).toMatchObject({ kind: 'in', reason: 'purchase', quantity: 5 });
    expect(
      stockMovementBodySchema.parse({ kind: 'out', reason: 'used', quantity: 2 }),
    ).toMatchObject({ kind: 'out', reason: 'used', quantity: 2 });
    expect(
      stockMovementBodySchema.parse({
        kind: 'adjustment',
        reason: 'correction',
        quantity: -3,
        note: 'Contagem física',
      }),
    ).toMatchObject({ kind: 'adjustment', reason: 'correction', quantity: -3 });
    expect(
      stockMovementBodySchema.parse({
        kind: 'adjustment',
        reason: 'correction',
        quantity: 4,
        note: 'Encontrados no almoxarifado',
      }),
    ).toMatchObject({ kind: 'adjustment', reason: 'correction', quantity: 4 });
  });

  it('rejects zero, float, negative quantity for non-adjustment, and note over 200 chars', () => {
    expect(
      stockMovementBodySchema.safeParse({ kind: 'in', reason: 'purchase', quantity: 0 }).success,
    ).toBe(false);
    expect(
      stockMovementBodySchema.safeParse({ kind: 'adjustment', reason: 'correction', quantity: 0 })
        .success,
    ).toBe(false);
    expect(
      stockMovementBodySchema.safeParse({ kind: 'in', reason: 'purchase', quantity: -2 }).success,
    ).toBe(false);
    expect(
      stockMovementBodySchema.safeParse({ kind: 'out', reason: 'used', quantity: -1 }).success,
    ).toBe(false);
    expect(
      stockMovementBodySchema.safeParse({ kind: 'in', reason: 'purchase', quantity: 1.5 }).success,
    ).toBe(false);
    expect(
      stockMovementBodySchema.safeParse({
        kind: 'in',
        reason: 'purchase',
        quantity: 1,
        note: 'a'.repeat(STOCK_MOVEMENT_NOTE_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
  });

  it('leaves coded business rules (loan_route_only, reason_not_allowed, note_required) to movementAllowed', () => {
    expect(
      stockMovementBodySchema.safeParse({ kind: 'out', reason: 'delivery', quantity: 1 }).success,
    ).toBe(true);
    expect(
      stockMovementBodySchema.safeParse({ kind: 'return', reason: 'loan_return', quantity: 1 })
        .success,
    ).toBe(true);
    expect(
      stockMovementBodySchema.safeParse({ kind: 'in', reason: 'damaged', quantity: 1 }).success,
    ).toBe(true);
    expect(
      stockMovementBodySchema.safeParse({ kind: 'adjustment', reason: 'correction', quantity: -1 })
        .success,
    ).toBe(true);
  });
});

describe('loanCreateBodySchema, loanReturnBodySchema, loanLostBodySchema (M8-D18)', () => {
  it('accepts a valid loan create body with optional lentOn and note', () => {
    expect(
      loanCreateBodySchema.parse({
        athleteId: ATHLETE_ID,
        variantId: VARIANT_ID,
        quantity: 2,
        lentOn: '2026-12-09',
        note: 'Uniforme de competição',
      }),
    ).toEqual({
      athleteId: ATHLETE_ID,
      variantId: VARIANT_ID,
      quantity: 2,
      lentOn: '2026-12-09',
      note: 'Uniforme de competição',
    });
  });

  it('enforces loan quantity 1..20, ISO date on lentOn, and note <= 200', () => {
    expect(
      loanCreateBodySchema.safeParse({ athleteId: ATHLETE_ID, variantId: VARIANT_ID, quantity: 0 })
        .success,
    ).toBe(false);
    expect(
      loanCreateBodySchema.safeParse({
        athleteId: ATHLETE_ID,
        variantId: VARIANT_ID,
        quantity: LOAN_MAX_QUANTITY + 1,
      }).success,
    ).toBe(false);
    expect(
      loanCreateBodySchema.safeParse({
        athleteId: ATHLETE_ID,
        variantId: VARIANT_ID,
        quantity: 1,
        lentOn: '09/12/2026',
      }).success,
    ).toBe(false);
    expect(
      loanCreateBodySchema.safeParse({
        athleteId: ATHLETE_ID,
        variantId: VARIANT_ID,
        quantity: 1,
        note: 'a'.repeat(LOAN_NOTE_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
  });

  it('validates loanReturnBodySchema quantity 1..20', () => {
    expect(loanReturnBodySchema.parse({ quantity: 1 })).toEqual({ quantity: 1 });
    expect(loanReturnBodySchema.parse({ quantity: LOAN_MAX_QUANTITY })).toEqual({
      quantity: LOAN_MAX_QUANTITY,
    });
    expect(loanReturnBodySchema.safeParse({ quantity: 0 }).success).toBe(false);
    expect(loanReturnBodySchema.safeParse({ quantity: LOAN_MAX_QUANTITY + 1 }).success).toBe(false);
    expect(loanReturnBodySchema.safeParse({ quantity: 1.5 }).success).toBe(false);
  });

  it('validates loanLostBodySchema quantity 1..20 and optional note <= 200', () => {
    expect(loanLostBodySchema.parse({ quantity: 1 })).toEqual({ quantity: 1 });
    expect(loanLostBodySchema.parse({ quantity: 2, note: 'Extraviado em viagem' })).toEqual({
      quantity: 2,
      note: 'Extraviado em viagem',
    });
    expect(loanLostBodySchema.safeParse({ quantity: 0 }).success).toBe(false);
    expect(loanLostBodySchema.safeParse({ quantity: LOAN_MAX_QUANTITY + 1 }).success).toBe(false);
    expect(
      loanLostBodySchema.safeParse({
        quantity: 1,
        note: 'a'.repeat(LOAN_NOTE_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
  });
});
