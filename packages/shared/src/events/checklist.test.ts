import { describe, expect, it } from 'vitest';
import {
  evaluateChecklist,
  evaluateTravelAuthorization,
  type ChecklistDocumentType,
  type ChecklistInput,
} from './checklist.js';

const identity: ChecklistDocumentType = {
  id: 'identity',
  requirement: 'competition',
  active: true,
  minorsOnly: false,
};
const type = (id: string, extra: Partial<ChecklistDocumentType> = {}) => ({
  ...identity,
  id,
  ...extra,
});

const approved = (expiresAt: string | null = null) => ({ status: 'approved' as const, expiresAt });

const event = {
  type: 'external_competition' as const,
  startsAt: '2027-03-10T08:00:00-03:00',
  endsAt: '2027-03-12T18:00:00-03:00',
  requiresTravelAuthorization: true,
};

function input(extra: Partial<ChecklistInput> = {}): ChecklistInput {
  return {
    event,
    athlete: {
      birthDate: '2012-05-01',
      cbatNumber: '123456',
      cbatInscriptionValidUntil: '2027-12-31',
    },
    rsvp: 'yes',
    documentTypes: [identity],
    documents: new Map([['identity', approved()]]),
    authorizationStatus: 'approved',
    ...extra,
  };
}

const now = new Date('2027-03-01T12:00:00-03:00');
const checklist = (extra: Partial<ChecklistInput> = {}, at: Date = now) => {
  const result = evaluateChecklist(input(extra), at);
  if (!result) throw new Error('expected a checklist');
  return result;
};

describe('evaluateChecklist (M7-D10)', () => {
  it('is "Pronto" with RSVP yes, documents valid and the authorization approved', () => {
    expect(checklist()).toEqual({
      documents: [{ type: identity, status: 'approved' }],
      authorization: { required: true, status: 'approved', overdue: false },
      cbatWarnings: [],
      ready: true,
    });
  });

  it('treats an athlete without a stored birth date as a minor (M4-D23)', () => {
    const minorsOnly = type('guardian-id', { minorsOnly: true });
    const result = checklist({
      athlete: { birthDate: null, cbatNumber: '123456', cbatInscriptionValidUntil: '2027-12-31' },
      documentTypes: [identity, minorsOnly],
      authorizationStatus: null,
    });
    expect(result.documents.map((document) => document.type.id)).toEqual([
      'identity',
      'guardian-id',
    ]);
    expect(result.authorization).toEqual({ required: true, status: 'missing', overdue: false });
    expect(result.ready).toBe(false);
  });

  it.each(['foundation_event', 'meeting', 'uniform_delivery', 'social', 'other'] as const)(
    'does not exist for a %s',
    (eventType) => {
      expect(evaluateChecklist(input({ event: { ...event, type: eventType } }), now)).toBeNull();
    },
  );

  it.each([
    ['2027-03-09', 'expired', false],
    ['2027-03-10', 'approved', true],
  ])('reads a document expiring on %s as %s on the start date', (expiresAt, status, ready) => {
    const result = checklist({ documents: new Map([['identity', approved(expiresAt)]]) });
    expect(result.documents.map((document) => document.status)).toEqual([status]);
    expect(result.ready).toBe(ready);
  });

  it('judges the expiry on the start date, not on today nor on the last day', () => {
    // Still valid today, expired by the competition.
    const early = checklist({ documents: new Map([['identity', approved('2027-03-05')]]) });
    expect(early.documents[0]?.status).toBe('expired');
    // Valid on the start date even if it expires during the event.
    const during = checklist(
      { documents: new Map([['identity', approved('2027-03-11')]]) },
      new Date('2027-05-01T00:00:00Z'),
    );
    expect(during.documents[0]?.status).toBe('approved');
  });

  it.each([
    ['missing', undefined],
    ['pending', { status: 'pending' as const, expiresAt: null }],
    ['resubmit_requested', { status: 'resubmit_requested' as const, expiresAt: null }],
  ])('is not ready with a %s document', (status, version) => {
    const result = checklist({
      documents: new Map(version ? [['identity', version]] : []),
    });
    expect(result.documents[0]?.status).toBe(status);
    expect(result.ready).toBe(false);
  });

  it('asks only for active competition types that apply to the athlete', () => {
    const types = [
      identity,
      type('inactive', { active: false }),
      type('enrollment', { requirement: 'enrollment' }),
      type('optional', { requirement: 'optional' }),
      type('minors', { minorsOnly: true }),
    ];
    const ids = (birthDate: string) =>
      checklist({
        documentTypes: types,
        athlete: { ...input().athlete, birthDate },
      }).documents.map((document) => document.type.id);
    expect(ids('2012-05-01')).toEqual(['identity', 'minors']);
    expect(ids('2009-03-10')).toEqual(['identity']); // 18 on the start date
    expect(ids('2009-03-11')).toEqual(['identity', 'minors']); // 17 on the start date
  });

  it('is ready with no competition document type at all', () => {
    expect(checklist({ documentTypes: [] }).ready).toBe(true);
  });

  it.each([
    ['pending', false],
    ['no', false],
  ] as const)('is never ready with RSVP %s', (rsvp, ready) => {
    expect(checklist({ rsvp }).ready).toBe(ready);
  });

  it.each([null, 'pending', 'resubmit_requested'] as const)(
    'is not ready when a required authorization is %s',
    (authorizationStatus) => {
      const result = checklist({ authorizationStatus });
      expect(result.authorization.status).toBe(authorizationStatus ?? 'missing');
      expect(result.ready).toBe(false);
    },
  );

  it('is ready without an authorization when none is required (adult)', () => {
    const result = checklist({
      athlete: { ...input().athlete, birthDate: '2009-03-10' },
      authorizationStatus: null,
    });
    expect(result.authorization).toEqual({ required: false, status: 'missing', overdue: false });
    expect(result.ready).toBe(true);
  });
});

describe('CBAt warnings (M7-D10), never blocking', () => {
  const warnings = (cbatNumber: string | null, cbatInscriptionValidUntil: string | null) =>
    checklist({
      athlete: { birthDate: '2012-05-01', cbatNumber, cbatInscriptionValidUntil },
    });

  it.each([
    [null, '2027-12-31', ['cbat_number_missing']],
    ['', '2027-12-31', ['cbat_number_missing']],
    ['123', null, ['cbat_inscription_missing']],
    [null, null, ['cbat_number_missing', 'cbat_inscription_missing']],
    ['123', '2027-03-12', []], // the event's last day
    ['123', '2027-03-11', ['cbat_inscription_ends_before_event']],
    ['123', '2027-03-08', ['cbat_inscription_ends_before_event']], // within 72 h of the start
    ['123', '2026-01-01', ['cbat_inscription_ends_before_event']],
  ])('number %j, valid until %j', (number, validUntil, expected) => {
    const result = warnings(number, validUntil);
    expect(result.cbatWarnings).toEqual(expected);
    expect(result.ready).toBe(true);
  });
});

describe('CBAt warnings of an event that ends at 00:00 (DEV-218 review)', () => {
  // Ends at 00:00 of 13 March: its last day is the 12th, so an inscription valid until the 12th
  // covers it.
  const midnight = { ...event, endsAt: '2027-03-13T00:00:00-03:00' };

  it.each([
    ['2027-03-12', []],
    ['2027-03-11', ['cbat_inscription_ends_before_event']],
  ])('valid until %s', (validUntil, expected) => {
    const result = checklist({
      event: midnight,
      athlete: {
        birthDate: '2012-05-01',
        cbatNumber: '123',
        cbatInscriptionValidUntil: validUntil,
      },
    });
    expect(result.cbatWarnings).toEqual(expected);
  });
});

describe('evaluateTravelAuthorization: "Atrasada" from the start (M7-D11)', () => {
  const evaluate = (status: 'pending' | 'approved' | 'resubmit_requested' | null, at: string) =>
    evaluateTravelAuthorization(event, '2012-05-01', 'yes', status, new Date(at));

  it.each([
    [null, '2027-03-10T07:59:59-03:00', false],
    [null, '2027-03-10T08:00:00-03:00', true],
    ['resubmit_requested', '2027-03-10T08:00:00-03:00', true],
    ['pending', '2027-03-11T08:00:00-03:00', false],
    ['approved', '2027-03-11T08:00:00-03:00', false],
  ] as const)('status %s at %s: overdue %s', (status, at, overdue) => {
    expect(evaluate(status, at).overdue).toBe(overdue);
  });

  it('is never overdue when not required', () => {
    const result = evaluateTravelAuthorization(
      event,
      '1990-01-01',
      'yes',
      null,
      new Date('2027-04-01T00:00:00Z'),
    );
    expect(result).toEqual({ required: false, status: 'missing', overdue: false });
  });
});
