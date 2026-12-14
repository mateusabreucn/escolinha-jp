import { z } from 'zod';
import { optionalText, requiredText } from '../trainings/content.js';
import { isSiteHttpsUrl, SITE_URL_MAX_LENGTH } from './url.js';

/** The limits of M9-D2 to D4, enforced on the server with their own error codes. */
export const SITE_LIMITS = {
  heroHeadline: 80,
  heroSubline: 160,
  aboutText: 2000,
  aboutNumbers: 4,
  aboutNumberLabel: 60,
  aboutNumberValue: 30,
  openingHours: 160,
  directionsNote: 240,
  raceTitle: 120,
  raceCity: 120,
  racePlace: 160,
  raceNote: 120,
  partnerName: 120,
} as const;

export const SITE_CIRCUIT_YEAR_MIN = 2000;
export const SITE_CIRCUIT_YEAR_MAX = 2100;

/** The kinds of partner, in the order the site shows them (M9-D3). */
export const SITE_PARTNER_KINDS = [
  'realization',
  'sponsor',
  'partner',
  'supervision',
  'timing',
  'insurance',
] as const;
export type SitePartnerKind = (typeof SITE_PARTNER_KINDS)[number];

/** The errors only these rules raise; the API answers each as 400 with this `code`. */
export type SiteProblem = 'invalid_url' | 'text_too_long' | 'too_many_numbers';

const PROBLEM_MESSAGES: Record<SiteProblem, string> = {
  invalid_url: 'Informe um link que comece com https:// e tenha até 500 caracteres.',
  text_too_long: 'Um dos textos passou do tamanho máximo permitido.',
  too_many_numbers: `Use no máximo ${SITE_LIMITS.aboutNumbers} números.`,
};

export const siteProblemMessage = (problem: SiteProblem): string => PROBLEM_MESSAGES[problem];

/**
 * The payload caps below only keep a request small. The real limits are `SITE_LIMITS`, checked by
 * the `*Problem` functions so that each breach answers its own code (`text_too_long`,
 * `too_many_numbers`, `invalid_url`) instead of a generic validation error.
 */
const TEXT_PAYLOAD_MAX = 1000;
const LONG_TEXT_PAYLOAD_MAX = 10_000;
const URL_PAYLOAD_MAX = 2000;

const circuitYear = z.number().int().min(SITE_CIRCUIT_YEAR_MIN).max(SITE_CIRCUIT_YEAR_MAX);

const calendarDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
  }, 'Informe uma data válida.');

const imageId = z.uuid().nullish();

/** WhatsApp number: digits only, 10 to 15 of them (country code and area code included). */
const whatsapp = z
  .string()
  .trim()
  .refine((value) => value === '' || /^\d{10,15}$/.test(value), 'Use só números, com DDD.')
  .nullish();

const aboutNumber = z.strictObject({
  label: requiredText(200),
  value: requiredText(200),
});

/** The body of `PATCH /site/settings` (M9-D4, D5): any subset of the fields, at least one. */
export const siteSettingsUpdateSchema = z
  .strictObject({
    activeCircuitYear: circuitYear.optional(),
    heroHeadline: optionalText(TEXT_PAYLOAD_MAX),
    heroSubline: optionalText(TEXT_PAYLOAD_MAX),
    heroImageFileId: imageId,
    aboutText: optionalText(LONG_TEXT_PAYLOAD_MAX),
    aboutImageFileId: imageId,
    aboutNumbers: z.array(aboutNumber).max(20).optional(),
    instagramUrl: optionalText(URL_PAYLOAD_MAX),
    whatsapp,
    openingHours: optionalText(TEXT_PAYLOAD_MAX),
    directionsNote: optionalText(TEXT_PAYLOAD_MAX),
    mapUrl: optionalText(URL_PAYLOAD_MAX),
    showRaces: z.boolean().optional(),
    showAbout: z.boolean().optional(),
    showPartners: z.boolean().optional(),
    showNews: z.boolean().optional(),
    showEvents: z.boolean().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo.' });
export type SiteSettingsUpdate = z.output<typeof siteSettingsUpdateSchema>;

const tooLong = (value: string | null | undefined, max: number) =>
  value !== null && value !== undefined && value.length > max;
const badUrl = (value: string | null | undefined) =>
  value !== null && value !== undefined && value !== '' && !isSiteHttpsUrl(value);

/**
 * The rules of a settings save that have their own code: link, text length and "números" count.
 * Fields that are absent or null are not checked (null clears a field).
 */
export function siteSettingsProblem(
  input: Pick<
    SiteSettingsUpdate,
    | 'heroHeadline'
    | 'heroSubline'
    | 'aboutText'
    | 'aboutNumbers'
    | 'instagramUrl'
    | 'openingHours'
    | 'directionsNote'
    | 'mapUrl'
  >,
): SiteProblem | null {
  if (badUrl(input.instagramUrl) || badUrl(input.mapUrl)) return 'invalid_url';
  if ((input.aboutNumbers?.length ?? 0) > SITE_LIMITS.aboutNumbers) return 'too_many_numbers';
  if (
    tooLong(input.heroHeadline, SITE_LIMITS.heroHeadline) ||
    tooLong(input.heroSubline, SITE_LIMITS.heroSubline) ||
    tooLong(input.aboutText, SITE_LIMITS.aboutText) ||
    tooLong(input.openingHours, SITE_LIMITS.openingHours) ||
    tooLong(input.directionsNote, SITE_LIMITS.directionsNote) ||
    (input.aboutNumbers ?? []).some(
      (entry) =>
        entry.label.length > SITE_LIMITS.aboutNumberLabel ||
        entry.value.length > SITE_LIMITS.aboutNumberValue,
    )
  ) {
    return 'text_too_long';
  }
  return null;
}

/** The body of `POST /site/races` (M9-D2). `isSample` is never accepted from a client. */
export const siteRaceCreateSchema = z.strictObject({
  circuitYear,
  title: requiredText(TEXT_PAYLOAD_MAX),
  raceDate: calendarDay,
  city: requiredText(TEXT_PAYLOAD_MAX),
  place: optionalText(TEXT_PAYLOAD_MAX),
  imageFileId: imageId,
  registrationUrl: optionalText(URL_PAYLOAD_MAX),
  note: optionalText(TEXT_PAYLOAD_MAX),
});
export type SiteRaceCreate = z.output<typeof siteRaceCreateSchema>;

/** The body of `PATCH /site/races/:id`: any subset, at least one field. */
export const siteRaceUpdateSchema = z
  .strictObject({
    circuitYear: circuitYear.optional(),
    title: requiredText(TEXT_PAYLOAD_MAX).optional(),
    raceDate: calendarDay.optional(),
    city: requiredText(TEXT_PAYLOAD_MAX).optional(),
    place: optionalText(TEXT_PAYLOAD_MAX),
    imageFileId: imageId,
    registrationUrl: optionalText(URL_PAYLOAD_MAX),
    note: optionalText(TEXT_PAYLOAD_MAX),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo.' });
export type SiteRaceUpdate = z.output<typeof siteRaceUpdateSchema>;

export function siteRaceProblem(
  input: Pick<SiteRaceUpdate, 'title' | 'city' | 'place' | 'note' | 'registrationUrl'>,
): SiteProblem | null {
  if (badUrl(input.registrationUrl)) return 'invalid_url';
  if (
    tooLong(input.title, SITE_LIMITS.raceTitle) ||
    tooLong(input.city, SITE_LIMITS.raceCity) ||
    tooLong(input.place, SITE_LIMITS.racePlace) ||
    tooLong(input.note, SITE_LIMITS.raceNote)
  ) {
    return 'text_too_long';
  }
  return null;
}

/** The body of `POST /site/races/copy-year`: two different years. */
export const copyRaceYearSchema = z
  .strictObject({ fromYear: circuitYear, toYear: circuitYear })
  .refine((body) => body.fromYear !== body.toYear, {
    message: 'Escolha dois anos diferentes.',
    path: ['toYear'],
  });
export type CopyRaceYear = z.output<typeof copyRaceYearSchema>;

/** The body of `POST /site/partners` (M9-D3). Position and `isSample` are never client input. */
export const sitePartnerCreateSchema = z.strictObject({
  kind: z.enum(SITE_PARTNER_KINDS),
  name: requiredText(TEXT_PAYLOAD_MAX),
  logoFileId: imageId,
  linkUrl: optionalText(URL_PAYLOAD_MAX),
  active: z.boolean().optional(),
});
export type SitePartnerCreate = z.output<typeof sitePartnerCreateSchema>;

/** The body of `PATCH /site/partners/:id`: the kind and the position never change here. */
export const sitePartnerUpdateSchema = z
  .strictObject({
    name: requiredText(TEXT_PAYLOAD_MAX).optional(),
    logoFileId: imageId,
    linkUrl: optionalText(URL_PAYLOAD_MAX),
    active: z.boolean().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo.' });
export type SitePartnerUpdate = z.output<typeof sitePartnerUpdateSchema>;

export function sitePartnerProblem(
  input: Pick<SitePartnerUpdate, 'name' | 'linkUrl'>,
): SiteProblem | null {
  if (badUrl(input.linkUrl)) return 'invalid_url';
  if (tooLong(input.name, SITE_LIMITS.partnerName)) return 'text_too_long';
  return null;
}

export const SITE_PARTNER_DIRECTIONS = ['up', 'down'] as const;
/** The body of `POST /site/partners/:id/move`. */
export const sitePartnerMoveSchema = z.strictObject({ direction: z.enum(SITE_PARTNER_DIRECTIONS) });
export type SitePartnerMove = z.output<typeof sitePartnerMoveSchema>;

export { SITE_URL_MAX_LENGTH };
