import { describe, expect, it } from 'vitest';
import {
  ATHLETE_STATUSES,
  DOCUMENT_REQUIREMENTS,
  DOCUMENT_STATUSES,
  ENROLLMENT_STATUSES,
  GUARDIAN_RELATIONSHIPS,
  SEXES,
  athleteStatusLabels,
  documentRequirementLabels,
  documentStatusLabels,
  enrollmentStatusLabels,
  guardianRelationshipLabels,
  sexLabels,
} from './labels.js';

describe('enum values match the DBML', () => {
  it('lists every value, in the DBML order', () => {
    expect(SEXES).toEqual(['female', 'male']);
    expect(ATHLETE_STATUSES).toEqual(['active', 'on_leave', 'inactive']);
    expect(GUARDIAN_RELATIONSHIPS).toEqual([
      'mother',
      'father',
      'grandparent',
      'uncle_aunt',
      'sibling',
      'legal_guardian',
      'other',
    ]);
    expect(ENROLLMENT_STATUSES).toEqual(['pending', 'in_review', 'approved', 'rejected']);
    expect(DOCUMENT_REQUIREMENTS).toEqual(['enrollment', 'competition', 'optional']);
    expect(DOCUMENT_STATUSES).toEqual(['pending', 'approved', 'resubmit_requested']);
  });
});

describe('pt-BR labels', () => {
  it('labels every value of every enum with a Portuguese text, never the raw value', () => {
    const pairs: [readonly string[], Record<string, string>][] = [
      [SEXES, sexLabels],
      [ATHLETE_STATUSES, athleteStatusLabels],
      [GUARDIAN_RELATIONSHIPS, guardianRelationshipLabels],
      [ENROLLMENT_STATUSES, enrollmentStatusLabels],
      [DOCUMENT_REQUIREMENTS, documentRequirementLabels],
      [DOCUMENT_STATUSES, documentStatusLabels],
    ];
    for (const [values, labels] of pairs) {
      expect(Object.keys(labels)).toEqual([...values]);
      for (const value of values) {
        expect(labels[value]).toBeTruthy();
        expect(labels[value]).not.toBe(value);
      }
    }
  });

  it('uses the glossary wording', () => {
    expect(enrollmentStatusLabels).toEqual({
      pending: 'Pendente',
      in_review: 'Em análise',
      approved: 'Aprovada',
      rejected: 'Recusada',
    });
    expect(athleteStatusLabels.on_leave).toBe('Afastado');
    expect(guardianRelationshipLabels.legal_guardian).toBe('Responsável legal');
    expect(documentStatusLabels.resubmit_requested).toBe('Reenvio solicitado');
  });
});
