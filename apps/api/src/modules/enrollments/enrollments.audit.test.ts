import { describe, expect, it } from 'vitest';
import { diffChanges } from '../audit/audit.service.js';
import { sensitivePaths, snapshotPaths } from './enrollments.audit.js';

describe('snapshotPaths', () => {
  it('flattens nested objects into dot paths and keeps arrays of plain values whole', () => {
    expect(
      snapshotPaths({
        athlete: { fullName: 'Ana', cpf: '1' },
        modalityIds: ['a', 'b'],
        imageConsent: true,
        school: {},
      }),
    ).toEqual({
      'athlete.fullName': 'Ana',
      'athlete.cpf': '1',
      modalityIds: ['a', 'b'],
      imageConsent: true,
    });
  });

  it('numbers the items of an array of objects', () => {
    expect(snapshotPaths({ guardians: [{ fullName: 'Carla' }, { fullName: 'Rui' }] })).toEqual({
      'guardians.0.fullName': 'Carla',
      'guardians.1.fullName': 'Rui',
    });
  });

  it('returns an empty record for anything that is not an object', () => {
    expect(snapshotPaths(null)).toEqual({});
    expect(snapshotPaths('text')).toEqual({});
  });
});

describe('sensitivePaths', () => {
  it('lists every health and socioeconomic path of both snapshots, and nothing else', () => {
    const before = snapshotPaths({ health: { allergies: 'x' }, athlete: { fullName: 'A' } });
    const after = snapshotPaths({
      health: { medicalNotes: 'y' },
      socioeconomic: { householdSize: 3 },
      healthy: 'not a tier',
    });
    expect(sensitivePaths(before, after).sort()).toEqual([
      'health.allergies',
      'health.medicalNotes',
      'socioeconomic.householdSize',
    ]);
  });

  it('makes the audit diff carry health and socioeconomic changes by name only', () => {
    const before = snapshotPaths({ health: { allergies: 'valor-a' }, athlete: { fullName: 'A' } });
    const after = snapshotPaths({ health: {}, athlete: { fullName: 'B' } });
    expect(diffChanges(before, after, sensitivePaths(before, after))).toEqual({
      'athlete.fullName': { before: 'A', after: 'B' },
      'health.allergies': { redacted: true },
    });
  });
});
