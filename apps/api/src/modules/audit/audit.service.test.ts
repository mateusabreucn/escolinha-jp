import { describe, expect, it } from 'vitest';
import { diffChanges } from './audit.service.js';

describe('diffChanges', () => {
  it('keeps only the fields that changed, as before/after pairs', () => {
    const changes = diffChanges(
      { fullName: 'Maria Silva', email: 'a@example.com' },
      { fullName: 'Maria Souza', email: 'a@example.com' },
    );
    expect(changes).toEqual({ fullName: { before: 'Maria Silva', after: 'Maria Souza' } });
  });

  it('treats a missing side as null (create and delete)', () => {
    expect(diffChanges(undefined, { fullName: 'Maria' })).toEqual({
      fullName: { before: null, after: 'Maria' },
    });
    expect(diffChanges({ fullName: 'Maria' }, undefined)).toEqual({
      fullName: { before: 'Maria', after: null },
    });
  });

  it('returns an empty object when nothing changed', () => {
    expect(diffChanges({ a: 1, b: { c: [1, 2] } }, { a: 1, b: { c: [1, 2] } })).toEqual({});
  });

  it('lists a changed sensitive field by name only, with no values', () => {
    const changes = diffChanges(
      { allergies: 'peanuts', fullName: 'Maria' },
      { allergies: 'none', fullName: 'Maria' },
      ['allergies'],
    );
    expect(changes).toEqual({ allergies: { redacted: true } });
    expect(JSON.stringify(changes)).not.toContain('peanuts');
    expect(JSON.stringify(changes)).not.toContain('none');
  });

  it('omits an unchanged sensitive field', () => {
    expect(diffChanges({ allergies: 'x' }, { allergies: 'x' }, ['allergies'])).toEqual({});
  });

  it('redacts a sensitive field that is only added or removed', () => {
    expect(diffChanges({}, { income: 1000 }, ['income'])).toEqual({ income: { redacted: true } });
    expect(diffChanges({ income: 1000 }, {}, ['income'])).toEqual({ income: { redacted: true } });
  });

  it('keeps an unchanged key field, so the entry says which linked row changed', () => {
    const changes = diffChanges(
      { guardianPersonId: 'p-1', relationship: 'mother', isPrimary: false },
      { guardianPersonId: 'p-1', relationship: 'father', isPrimary: false },
      [],
      ['guardianPersonId'],
    );
    expect(changes).toEqual({
      guardianPersonId: { before: 'p-1', after: 'p-1' },
      relationship: { before: 'mother', after: 'father' },
    });
  });

  it('compares dates by value', () => {
    expect(diffChanges({ at: new Date('2026-01-01') }, { at: new Date('2026-01-01') })).toEqual({});
  });
});
