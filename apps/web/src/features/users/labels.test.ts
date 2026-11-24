import { STORED_ROLES } from '@escolinha/shared';
import { describe, expect, it } from 'vitest';
import * as labels from './labels';

describe('user labels', () => {
  it('has a pt-BR label for exactly the stored roles of @escolinha/shared', () => {
    expect(Object.keys(labels.roleLabels).sort()).toEqual([...STORED_ROLES].sort());
    for (const role of STORED_ROLES) expect(labels.roleLabels[role]).not.toBe('');
  });

  it('does not keep its own copy of the stored role list', () => {
    expect(labels).not.toHaveProperty('STORED_ROLES');
  });
});
