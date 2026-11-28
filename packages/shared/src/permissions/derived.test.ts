import { describe, expect, it } from 'vitest';
import { derivedRolesOf } from './derived.js';

describe('derivedRolesOf', () => {
  it('is empty without athlete record or guardian links', () => {
    expect(derivedRolesOf({ athleteIds: [], guardianOfAthleteIds: [] })).toEqual([]);
  });

  it('gives athlete for an own athlete record and guardian for guardian links', () => {
    expect(derivedRolesOf({ athleteIds: ['a-1'], guardianOfAthleteIds: [] })).toEqual(['athlete']);
    expect(derivedRolesOf({ athleteIds: [], guardianOfAthleteIds: ['a-2'] })).toEqual(['guardian']);
  });

  it('lists both in DERIVED_ROLES order', () => {
    expect(derivedRolesOf({ athleteIds: ['a-1'], guardianOfAthleteIds: ['a-2', 'a-3'] })).toEqual([
      'athlete',
      'guardian',
    ]);
  });
});
