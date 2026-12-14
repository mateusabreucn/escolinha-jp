import { describe, expect, it } from 'vitest';
import {
  copyRaceYearSchema,
  sitePartnerCreateSchema,
  sitePartnerProblem,
  sitePartnerUpdateSchema,
  siteRaceCreateSchema,
  siteRaceProblem,
  siteRaceUpdateSchema,
  siteSettingsProblem,
  siteSettingsUpdateSchema,
} from './schemas.js';

const IMAGE_ID = '3f2b1c0e-6a52-4d3e-9f10-2f4f9a1b7c11';
const validRace = {
  circuitYear: 2027,
  title: '1ª Etapa',
  raceDate: '2027-04-05',
  city: 'Rio Verde',
};

describe('siteSettingsProblem (M9-D4, D14)', () => {
  it.each([
    ['hero headline of 81 characters', { heroHeadline: 'a'.repeat(81) }, 'text_too_long'],
    ['hero sub-line of 161 characters', { heroSubline: 'a'.repeat(161) }, 'text_too_long'],
    ['about text of 2001 characters', { aboutText: 'a'.repeat(2001) }, 'text_too_long'],
    ['opening hours of 161 characters', { openingHours: 'a'.repeat(161) }, 'text_too_long'],
    ['directions note of 241 characters', { directionsNote: 'a'.repeat(241) }, 'text_too_long'],
    [
      'a número label of 61 characters',
      { aboutNumbers: [{ label: 'a'.repeat(61), value: '17' }] },
      'text_too_long',
    ],
    [
      'a número value of 31 characters',
      { aboutNumbers: [{ label: 'anos', value: '1'.repeat(31) }] },
      'text_too_long',
    ],
    [
      'five números',
      { aboutNumbers: Array.from({ length: 5 }, (_, i) => ({ label: `n${i}`, value: '1' })) },
      'too_many_numbers',
    ],
    ['an http Instagram URL', { instagramUrl: 'http://instagram.com/x' }, 'invalid_url'],
    ['a map link with credentials', { mapUrl: 'https://u:p@maps.app.goo.gl/x' }, 'invalid_url'],
  ])('refuses %s with %s', (_name, input, code) => {
    expect(siteSettingsProblem(input)).toBe(code);
  });

  it('accepts every field at its limit', () => {
    expect(
      siteSettingsProblem({
        heroHeadline: 'a'.repeat(80),
        heroSubline: 'a'.repeat(160),
        aboutText: 'a'.repeat(2000),
        openingHours: 'a'.repeat(160),
        directionsNote: 'a'.repeat(240),
        aboutNumbers: Array.from({ length: 4 }, (_, i) => ({ label: `n${i}`, value: '1' })),
        instagramUrl: 'https://www.instagram.com/escolinhajp/',
        mapUrl: 'https://maps.app.goo.gl/abc',
      }),
    ).toBeNull();
  });

  it('accepts null to clear a field', () => {
    expect(
      siteSettingsProblem({ instagramUrl: null, aboutText: null, aboutNumbers: [] }),
    ).toBeNull();
  });
});

describe('siteSettingsUpdateSchema', () => {
  it('requires at least one field', () => {
    expect(siteSettingsUpdateSchema.safeParse({}).success).toBe(false);
  });

  it.each(['11999998888', '5564999998888'])('accepts the WhatsApp number %s', (whatsapp) => {
    expect(siteSettingsUpdateSchema.safeParse({ whatsapp }).success).toBe(true);
  });

  it.each(['(64) 99999-8888', '+5564999998888', '12345', '1'.repeat(16), 'abc'])(
    'refuses the WhatsApp number %s (digits only, 10 to 15)',
    (whatsapp) => {
      expect(siteSettingsUpdateSchema.safeParse({ whatsapp }).success).toBe(false);
    },
  );

  it('allows clearing the WhatsApp number with null', () => {
    expect(siteSettingsUpdateSchema.safeParse({ whatsapp: null }).success).toBe(true);
  });

  it('refuses an active circuit year outside 2000 to 2100', () => {
    expect(siteSettingsUpdateSchema.safeParse({ activeCircuitYear: 1999 }).success).toBe(false);
    expect(siteSettingsUpdateSchema.safeParse({ activeCircuitYear: 2101 }).success).toBe(false);
    expect(siteSettingsUpdateSchema.safeParse({ activeCircuitYear: 2027 }).success).toBe(true);
  });

  it('refuses an image id that is not a uuid', () => {
    expect(siteSettingsUpdateSchema.safeParse({ heroImageFileId: 'abc' }).success).toBe(false);
    expect(siteSettingsUpdateSchema.safeParse({ heroImageFileId: IMAGE_ID }).success).toBe(true);
  });

  it('refuses an unknown field (no mass assignment of sampleContent)', () => {
    expect(siteSettingsUpdateSchema.safeParse({ sampleContent: true }).success).toBe(false);
  });
});

describe('races', () => {
  it('accepts a minimal race and a complete one', () => {
    expect(siteRaceCreateSchema.safeParse(validRace).success).toBe(true);
    expect(
      siteRaceCreateSchema.safeParse({
        ...validRace,
        place: 'Parque Municipal',
        imageFileId: IMAGE_ID,
        registrationUrl: 'https://example.org/inscricao',
        note: 'Lote 1 até 20/03',
      }).success,
    ).toBe(true);
  });

  it.each([
    ['a missing title', { ...validRace, title: '' }],
    ['a missing city', { ...validRace, city: ' ' }],
    ['an impossible date', { ...validRace, raceDate: '2027-02-30' }],
    ['a date with a time', { ...validRace, raceDate: '2027-04-05T10:00:00Z' }],
    ['a year out of range', { ...validRace, circuitYear: 1999 }],
    ['an unknown field', { ...validRace, isSample: true }],
  ])('refuses %s', (_name, body) => {
    expect(siteRaceCreateSchema.safeParse(body).success).toBe(false);
  });

  it('update needs at least one field and cannot send is_sample', () => {
    expect(siteRaceUpdateSchema.safeParse({}).success).toBe(false);
    expect(siteRaceUpdateSchema.safeParse({ note: null }).success).toBe(true);
    expect(siteRaceUpdateSchema.safeParse({ isSample: true }).success).toBe(false);
  });

  it.each([
    ['a title of 121 characters', { title: 'a'.repeat(121) }, 'text_too_long'],
    ['a city of 121 characters', { city: 'a'.repeat(121) }, 'text_too_long'],
    ['a place of 161 characters', { place: 'a'.repeat(161) }, 'text_too_long'],
    ['a note of 121 characters', { note: 'a'.repeat(121) }, 'text_too_long'],
    ['an http registration link', { registrationUrl: 'http://example.org' }, 'invalid_url'],
  ])('siteRaceProblem refuses %s with %s', (_name, input, code) => {
    expect(siteRaceProblem(input)).toBe(code);
  });

  it('siteRaceProblem accepts a note of 120 characters and no link', () => {
    expect(siteRaceProblem({ note: 'a'.repeat(120), registrationUrl: null })).toBeNull();
  });

  it('copy-year needs two different years in range', () => {
    expect(copyRaceYearSchema.safeParse({ fromYear: 2026, toYear: 2027 }).success).toBe(true);
    expect(copyRaceYearSchema.safeParse({ fromYear: 2026, toYear: 2026 }).success).toBe(false);
    expect(copyRaceYearSchema.safeParse({ fromYear: 1999, toYear: 2027 }).success).toBe(false);
  });
});

describe('partners', () => {
  const validPartner = { kind: 'sponsor', name: 'Prefeitura' };

  it('accepts the six kinds and refuses others', () => {
    for (const kind of [
      'realization',
      'sponsor',
      'partner',
      'supervision',
      'timing',
      'insurance',
    ]) {
      expect(sitePartnerCreateSchema.safeParse({ ...validPartner, kind }).success).toBe(true);
    }
    expect(sitePartnerCreateSchema.safeParse({ ...validPartner, kind: 'friend' }).success).toBe(
      false,
    );
  });

  it('refuses an empty name, position and is_sample from the client', () => {
    expect(sitePartnerCreateSchema.safeParse({ ...validPartner, name: ' ' }).success).toBe(false);
    expect(sitePartnerCreateSchema.safeParse({ ...validPartner, position: 0 }).success).toBe(false);
    expect(sitePartnerCreateSchema.safeParse({ ...validPartner, isSample: true }).success).toBe(
      false,
    );
  });

  it('update allows active and cannot change the kind', () => {
    expect(sitePartnerUpdateSchema.safeParse({ active: false }).success).toBe(true);
    expect(sitePartnerUpdateSchema.safeParse({ kind: 'partner' }).success).toBe(false);
    expect(sitePartnerUpdateSchema.safeParse({}).success).toBe(false);
  });

  it.each([
    ['a name of 121 characters', { name: 'a'.repeat(121) }, 'text_too_long'],
    ['an http link', { linkUrl: 'http://example.org' }, 'invalid_url'],
  ])('sitePartnerProblem refuses %s with %s', (_name, input, code) => {
    expect(sitePartnerProblem(input)).toBe(code);
  });
});
