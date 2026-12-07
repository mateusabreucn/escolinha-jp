import { describe, expect, it } from 'vitest';
import {
  convocationBodySchema,
  eventBodySchema,
  eventCancelBodySchema,
  eventJoinBodySchema,
  eventProblem,
  eventUpdateSchema,
  participationDisciplinesBodySchema,
  rsvpBodySchema,
  travelAuthorizationReviewBodySchema,
} from './schemas.js';

const ID = '0b6c2f1e-8f0a-4a43-9a0e-7d9d3a1c2b11';
const OTHER_ID = '1c7d3a2f-9b1b-4b54-8b1f-8e0e4b2d3c22';

const minimal = {
  title: 'Reunião de pais',
  type: 'meeting',
  startsAt: '2027-03-10T19:00:00-03:00',
  endsAt: '2027-03-10T21:00:00-03:00',
};

describe('eventBodySchema (M7-D2)', () => {
  it('defaults to exclusive and every checkbox off', () => {
    expect(eventBodySchema.parse(minimal)).toEqual({
      ...minimal,
      access: 'exclusive',
      categoryIds: [],
      countsForAttendance: false,
      requiresTravelAuthorization: false,
      showOnWebsite: false,
    });
  });

  it.each([
    ['title', ''],
    ['title', 'x'.repeat(121)],
    ['title', 'a\u0000b'],
    ['type', 'party'],
    ['access', 'public'],
    ['startsAt', '2027-03-10'],
    ['startsAt', '2027-03-10T19:00:00'],
    ['location', 'x'.repeat(201)],
    ['city', 'x'.repeat(81)],
    ['state', 'go'],
    ['description', 'x'.repeat(4001)],
    ['organizerName', 'x'.repeat(121)],
    ['level', 'world'],
    ['infoUrl', 'http://example.org'],
    ['infoUrl', 'javascript:alert(1)'],
    ['infoUrl', 'https:example.org'],
    ['infoUrl', 'https://exa mple.org'],
    ['resultsUrl', `https://example.org/${'x'.repeat(500)}`],
    ['categoryIds', ['sub-14']],
    ['categoryIds', [ID, ID]],
  ])('rejects %s = %j', (field, value) => {
    const result = eventBodySchema.safeParse({ ...minimal, [field]: value });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(field);
  });

  it('accepts a full competition', () => {
    const full = {
      ...minimal,
      type: 'external_competition',
      access: 'open',
      location: 'Estádio',
      city: 'Goiânia',
      state: 'GO',
      description: 'Levar uniforme.\nChegar cedo.',
      infoUrl: 'https://example.org/regulamento.pdf',
      resultsUrl: 'https://example.org/resultados',
      level: 'state',
      organizerName: 'FAGO',
      categoryIds: [ID, OTHER_ID],
      countsForAttendance: true,
      requiresTravelAuthorization: true,
      showOnWebsite: true,
    };
    expect(eventBodySchema.parse(full)).toEqual(full);
  });

  it('reads an empty link as none', () => {
    expect(eventBodySchema.parse({ ...minimal, infoUrl: '' }).infoUrl).toBeNull();
  });

  it.each([minimal.startsAt, '2027-03-10T18:59:59-03:00'])('rejects an end of %s', (endsAt) => {
    const result = eventBodySchema.safeParse({ ...minimal, endsAt });
    expect(result.error?.issues[0]?.path).toEqual(['endsAt']);
  });
});

describe('eventUpdateSchema', () => {
  it('keeps only what changes, with no default sneaking in', () => {
    expect(eventUpdateSchema.parse({ title: 'Novo' })).toEqual({ title: 'Novo' });
    expect(eventUpdateSchema.parse({ level: null })).toEqual({ level: null });
  });

  it('needs at least one field', () => {
    expect(eventUpdateSchema.safeParse({}).success).toBe(false);
  });

  it('rejects an end before the start when both change', () => {
    const body = { startsAt: minimal.endsAt, endsAt: minimal.startsAt };
    expect(eventUpdateSchema.safeParse(body).success).toBe(false);
  });
});

describe('eventProblem: the rules with their own codes, applied to the merged row', () => {
  const row = {
    type: 'external_competition' as const,
    access: 'open' as const,
    startsAt: '2027-03-01T08:00:00-03:00',
    endsAt: '2027-03-14T18:00:00-03:00',
    showOnWebsite: true,
    level: 'state' as const,
    organizerName: 'FAGO',
  };

  it('accepts a 14-day open competition shown on the site', () => {
    expect(eventProblem(row)).toBeNull();
  });

  it.each([
    [{ endsAt: '2027-03-15T08:00:00-03:00' }, 'event_too_long'],
    [{ endsAt: row.startsAt }, 'invalid_event_period'],
    [{ access: 'exclusive' as const }, 'website_requires_open_event'],
    [{ type: 'meeting' as const }, 'level_only_for_competitions'],
    [{ type: 'meeting' as const, level: null }, 'level_only_for_competitions'],
    [{ type: 'meeting' as const, organizerName: null }, 'level_only_for_competitions'],
  ])('answers %j with %s', (change, problem) => {
    expect(eventProblem({ ...row, ...change })).toBe(problem);
  });

  it('accepts another type with no level and no organizer', () => {
    expect(eventProblem({ ...row, type: 'meeting', level: null, organizerName: '' })).toBeNull();
  });
});

describe('the other event forms', () => {
  it.each([
    ['', false],
    ['x'.repeat(501), false],
    ['Chuva', true],
  ])('cancel reason %j', (reason, ok) => {
    expect(eventCancelBodySchema.safeParse({ reason }).success).toBe(ok);
  });

  it('convokes at least one group or athlete (M7-D6)', () => {
    expect(convocationBodySchema.safeParse({}).success).toBe(false);
    expect(convocationBodySchema.safeParse({ groupIds: [], athleteIds: [] }).success).toBe(false);
    expect(convocationBodySchema.parse({ groupIds: [ID] })).toEqual({
      groupIds: [ID],
      athleteIds: [],
    });
    expect(convocationBodySchema.parse({ athleteIds: [ID] }).athleteIds).toEqual([ID]);
  });

  it('joins one athlete', () => {
    expect(eventJoinBodySchema.safeParse({ athleteId: ID }).success).toBe(true);
    expect(eventJoinBodySchema.safeParse({}).success).toBe(false);
  });

  it('answers yes or no, never pending (M7-D7)', () => {
    expect(rsvpBodySchema.safeParse({ rsvp: 'yes' }).success).toBe(true);
    expect(rsvpBodySchema.safeParse({ rsvp: 'no' }).success).toBe(true);
    expect(rsvpBodySchema.safeParse({ rsvp: 'pending' }).success).toBe(false);
  });

  it('sets distinct disciplines, possibly none (M7-D9)', () => {
    expect(participationDisciplinesBodySchema.safeParse({ disciplineIds: [] }).success).toBe(true);
    expect(participationDisciplinesBodySchema.safeParse({ disciplineIds: [ID, ID] }).success).toBe(
      false,
    );
  });

  it.each([
    [{ decision: 'approved' }, true],
    [{ decision: 'resubmit_requested', note: 'Falta a assinatura' }, true],
    [{ decision: 'resubmit_requested' }, false],
    [{ decision: 'resubmit_requested', note: '  ' }, false],
    [{ decision: 'resubmit_requested', note: 'x'.repeat(501) }, false],
    [{ decision: 'pending' }, false],
  ])('reviews an authorization with %j (M7-D11)', (body, ok) => {
    expect(travelAuthorizationReviewBodySchema.safeParse(body).success).toBe(ok);
  });
});
