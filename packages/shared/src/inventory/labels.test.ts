import { describe, expect, it } from 'vitest';
import {
  INVENTORY_ERROR_CODES,
  STOCK_MOVEMENT_KINDS,
  STOCK_MOVEMENT_REASONS,
  inventoryErrorLabel,
  inventoryErrorLabels,
  stockMovementKindLabels,
  stockMovementReasonLabels,
} from './labels.js';

describe('inventory pt-BR labels', () => {
  it.each(STOCK_MOVEMENT_KINDS)('has a pt-BR label for movement kind %s', (kind) => {
    const label = stockMovementKindLabels[kind];
    expect(label).toBeTruthy();
    expect(label).not.toBe(kind);
    expect(label).not.toMatch(/[._]/);
  });

  it.each(STOCK_MOVEMENT_REASONS)('has a pt-BR label for movement reason %s', (reason) => {
    const label = stockMovementReasonLabels[reason];
    expect(label).toBeTruthy();
    expect(label).not.toBe(reason);
    expect(label).not.toMatch(/[._]/);
  });

  it.each(INVENTORY_ERROR_CODES)('has a pt-BR error message for %s', (code) => {
    const label = inventoryErrorLabels[code];
    expect(label).toBeTruthy();
    expect(label).not.toBe(code);
    expect(label.endsWith('.')).toBe(true);
    expect(inventoryErrorLabel(code)).toBe(label);
  });

  it('returns a plain pt-BR fallback for an unknown error code', () => {
    const fallback = inventoryErrorLabel('some_unknown_code');
    expect(fallback).toBeTruthy();
    expect(fallback).not.toContain('some_unknown_code');
    expect(fallback.endsWith('.')).toBe(true);
  });
});
