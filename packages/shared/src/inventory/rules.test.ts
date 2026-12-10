import { describe, expect, it } from 'vitest';
import {
  STOCK_MOVEMENT_KINDS,
  STOCK_MOVEMENT_REASONS,
  type StockMovementKind,
  type StockMovementReason,
} from './labels.js';
import {
  MOVEMENT_REASONS_BY_KIND,
  canMarkLost,
  canReturn,
  isLowStock,
  isValidMovementDelta,
  loanActionProblem,
  loanClosed,
  loanOutstanding,
  lowStockDeficit,
  movementAllowed,
  movementDelta,
  type LoanQuantities,
  type MovementAllowedResult,
  type StockVariantLevel,
} from './rules.js';

describe('movementAllowed (M8-D17)', () => {
  const VALID_MANUAL_NON_LOANABLE: readonly [StockMovementKind, StockMovementReason][] = [
    ['in', 'purchase'],
    ['in', 'donation'],
    ['in', 'initial_count'],
    ['in', 'other'],
    ['out', 'used'],
    ['out', 'damaged'],
    ['out', 'lost'],
    ['out', 'other'],
    ['adjustment', 'correction'],
  ];

  const ALL_PAIRS: [StockMovementKind, StockMovementReason][] = STOCK_MOVEMENT_KINDS.flatMap(
    (kind) =>
      STOCK_MOVEMENT_REASONS.map((reason): [StockMovementKind, StockMovementReason] => [
        kind,
        reason,
      ]),
  );

  const expectedManualNonLoanable = (
    kind: StockMovementKind,
    reason: StockMovementReason,
  ): MovementAllowedResult => {
    if (
      (kind === 'out' && reason === 'delivery') ||
      (kind === 'return' && reason === 'loan_return')
    ) {
      return { ok: false, code: 'loan_route_only' };
    }
    const allowed = VALID_MANUAL_NON_LOANABLE.some(([k, r]) => k === kind && r === reason);
    return allowed ? { ok: true } : { ok: false, code: 'reason_not_allowed' };
  };

  it('covers all 40 (kind, reason) pairs in the matrix', () => {
    expect(ALL_PAIRS).toHaveLength(40);
  });

  it.each(ALL_PAIRS)(
    'manual movement (%s, %s) on a non-loanable item with note',
    (kind, reason) => {
      expect(
        movementAllowed(kind, reason, { loanable: false }, { note: 'Contagem física' }),
      ).toEqual(expectedManualNonLoanable(kind, reason));
    },
  );

  it('refuses "used" on a loanable item with reason_not_allowed', () => {
    expect(movementAllowed('out', 'used', { loanable: true })).toEqual({
      ok: false,
      code: 'reason_not_allowed',
    });
    expect(movementAllowed('out', 'used', { loanable: false })).toEqual({ ok: true });
  });

  it('allows damaged, lost and other on a loanable item', () => {
    expect(movementAllowed('out', 'damaged', { loanable: true })).toEqual({ ok: true });
    expect(movementAllowed('out', 'lost', { loanable: true })).toEqual({ ok: true });
    expect(movementAllowed('out', 'other', { loanable: true })).toEqual({ ok: true });
  });

  it('allows delivery and loan_return only when fromLoan is true', () => {
    expect(movementAllowed('out', 'delivery', { loanable: true })).toEqual({
      ok: false,
      code: 'loan_route_only',
    });
    expect(movementAllowed('out', 'delivery', { loanable: true }, { fromLoan: false })).toEqual({
      ok: false,
      code: 'loan_route_only',
    });
    expect(movementAllowed('out', 'delivery', { loanable: true }, { fromLoan: true })).toEqual({
      ok: true,
    });

    expect(movementAllowed('return', 'loan_return', { loanable: true })).toEqual({
      ok: false,
      code: 'loan_route_only',
    });
    expect(
      movementAllowed('return', 'loan_return', { loanable: true }, { fromLoan: false }),
    ).toEqual({
      ok: false,
      code: 'loan_route_only',
    });
    expect(
      movementAllowed('return', 'loan_return', { loanable: true }, { fromLoan: true }),
    ).toEqual({ ok: true });
  });

  it('refuses wrong kind with delivery/loan_return even when fromLoan is true', () => {
    expect(movementAllowed('in', 'delivery', { loanable: true }, { fromLoan: true })).toEqual({
      ok: false,
      code: 'reason_not_allowed',
    });
    expect(movementAllowed('out', 'loan_return', { loanable: true }, { fromLoan: true })).toEqual({
      ok: false,
      code: 'reason_not_allowed',
    });
  });

  it.each([undefined, null, '', '   ', '\t\n'])(
    'requires a non-blank note on adjustment/correction (rejects %j)',
    (note) => {
      expect(movementAllowed('adjustment', 'correction', { loanable: false }, { note })).toEqual({
        ok: false,
        code: 'note_required',
      });
    },
  );

  it('requires a note when options are omitted on adjustment/correction', () => {
    expect(movementAllowed('adjustment', 'correction', { loanable: false })).toEqual({
      ok: false,
      code: 'note_required',
    });
  });

  it('allows adjustment/correction when a trimmed note is present', () => {
    expect(
      movementAllowed(
        'adjustment',
        'correction',
        { loanable: true },
        { note: 'Acerto de inventário' },
      ),
    ).toEqual({ ok: true });
  });

  it('exposes MOVEMENT_REASONS_BY_KIND matching M8-D17', () => {
    expect(MOVEMENT_REASONS_BY_KIND).toEqual({
      in: ['purchase', 'donation', 'initial_count', 'other'],
      out: ['used', 'damaged', 'lost', 'other', 'delivery'],
      return: ['loan_return'],
      adjustment: ['correction'],
    });
  });
});

describe('movement sign rules (M8-D17)', () => {
  it.each<[StockMovementKind, number, number | null]>([
    ['in', 1, 1],
    ['in', 10, 10],
    ['in', 0, null],
    ['in', -3, null],
    ['in', 1.5, null],
    ['return', 1, 1],
    ['return', 4, 4],
    ['return', 0, null],
    ['return', -2, null],
    ['out', 1, -1],
    ['out', 5, -5],
    ['out', 0, null],
    ['out', -5, null],
    ['out', 2.2, null],
    ['adjustment', 3, 3],
    ['adjustment', -3, -3],
    ['adjustment', 0, null],
    ['adjustment', 0.5, null],
  ])('movementDelta(%s, %s) -> %s', (kind, quantity, expected) => {
    expect(movementDelta(kind, quantity)).toBe(expected);
  });

  it.each<[StockMovementKind, number, boolean]>([
    ['in', 1, true],
    ['in', 0, false],
    ['in', -1, false],
    ['in', 1.5, false],
    ['return', 2, true],
    ['return', 0, false],
    ['return', -2, false],
    ['out', -1, true],
    ['out', -10, true],
    ['out', 0, false],
    ['out', 1, false],
    ['out', -1.5, false],
    ['adjustment', 1, true],
    ['adjustment', -1, true],
    ['adjustment', 0, false],
    ['adjustment', 2.5, false],
  ])('isValidMovementDelta(%s, %s) -> %s', (kind, delta, expected) => {
    expect(isValidMovementDelta(kind, delta)).toBe(expected);
  });
});

describe('loan arithmetic (M8-D18)', () => {
  it.each<[string, LoanQuantities, number, boolean]>([
    ['fresh loan of 3', { quantity: 3, returnedQuantity: 0, lostQuantity: 0 }, 3, false],
    ['partial return (1 of 3)', { quantity: 3, returnedQuantity: 1, lostQuantity: 0 }, 2, false],
    ['partial lost (1 of 3)', { quantity: 3, returnedQuantity: 0, lostQuantity: 1 }, 2, false],
    [
      'partial return + lost leaving 1',
      { quantity: 4, returnedQuantity: 2, lostQuantity: 1 },
      1,
      false,
    ],
    [
      'fully returned',
      { quantity: 2, returnedQuantity: 2, lostQuantity: 0, closedAt: '2026-12-10T12:00:00Z' },
      0,
      true,
    ],
    [
      'returned + lost reaching quantity (without closedAt)',
      { quantity: 3, returnedQuantity: 2, lostQuantity: 1 },
      0,
      true,
    ],
    [
      'explicitly closed even with positive remaining',
      { quantity: 2, returnedQuantity: 0, lostQuantity: 0, closedAt: '2026-12-10T12:00:00Z' },
      2,
      true,
    ],
  ])('%s -> outstanding %i, closed %s', (_label, loan, expectedOutstanding, expectedClosed) => {
    expect(loanOutstanding(loan)).toBe(expectedOutstanding);
    expect(loanClosed(loan)).toBe(expectedClosed);
  });

  const partialLoan: LoanQuantities = {
    quantity: 5,
    returnedQuantity: 2,
    lostQuantity: 1,
    closedAt: null,
  }; // 2 outstanding

  const closedLoan: LoanQuantities = {
    quantity: 3,
    returnedQuantity: 2,
    lostQuantity: 1,
    closedAt: '2026-12-10T10:00:00Z',
  };

  it.each<[string, LoanQuantities, number, boolean]>([
    ['partial return within outstanding', partialLoan, 1, true],
    ['exact remaining return', partialLoan, 2, true],
    ['over-return above outstanding', partialLoan, 3, false],
    ['zero return', partialLoan, 0, false],
    ['negative return', partialLoan, -1, false],
    ['fractional return', partialLoan, 1.5, false],
    ['closed loan', closedLoan, 1, false],
  ])('canReturn / canMarkLost: %s (%o, %s) -> %s', (_label, loan, n, expected) => {
    expect(canReturn(loan, n)).toBe(expected);
    expect(canMarkLost(loan, n)).toBe(expected);
  });

  it('loanActionProblem reports loan_closed, loan_over_return, or null', () => {
    expect(loanActionProblem(closedLoan, 1)).toBe('loan_closed');
    expect(loanActionProblem(partialLoan, 3)).toBe('loan_over_return');
    expect(loanActionProblem(partialLoan, 0)).toBe('loan_over_return');
    expect(loanActionProblem(partialLoan, 2)).toBeNull();
  });
});

describe('isLowStock (M8-D19)', () => {
  it.each<[string, StockVariantLevel, boolean, number]>([
    ['below minimum (4 < 5)', { active: true, quantity: 4, minQuantity: 5 }, true, 1],
    ['empty below minimum (0 < 5)', { active: true, quantity: 0, minQuantity: 5 }, true, 5],
    ['at minimum (5 === 5) is not low', { active: true, quantity: 5, minQuantity: 5 }, false, 0],
    ['above minimum (6 > 5)', { active: true, quantity: 6, minQuantity: 5 }, false, 0],
    ['minimum 0 with quantity 0', { active: true, quantity: 0, minQuantity: 0 }, false, 0],
    ['minimum 0 with positive quantity', { active: true, quantity: 10, minQuantity: 0 }, false, 0],
    ['inactive variant below minimum', { active: false, quantity: 2, minQuantity: 5 }, false, 0],
    ['inactive variant empty', { active: false, quantity: 0, minQuantity: 5 }, false, 0],
  ])('%s -> isLowStock=%s, deficit=%i', (_label, variant, expectedLow, expectedDeficit) => {
    expect(isLowStock(variant)).toBe(expectedLow);
    expect(lowStockDeficit(variant)).toBe(expectedDeficit);
  });
});
