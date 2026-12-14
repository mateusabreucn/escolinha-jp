import {
  SITE_CIRCUIT_YEAR_MAX,
  SITE_CIRCUIT_YEAR_MIN,
  SITE_PARTNER_KINDS,
  SITE_RACE_STATUSES,
} from '@escolinha/shared';
import { z } from 'zod';
import { SITE_IMAGE_PURPOSES } from '../files/files.images.js';

export const siteImagePurposeSchema = z.enum(SITE_IMAGE_PURPOSES);

/** Documents the multipart body of `POST /site/images`; the handler reads the parts itself. */
export const uploadSiteImageBodySchema = z.object({
  file: z
    .file()
    .describe(
      'JPEG, PNG or WEBP, at most 5 MB; the type is detected from the content, not the name',
    ),
  purpose: siteImagePurposeSchema.describe(
    'Where the image is used: a logo is cut to 800 px, the others to 2000 px',
  ),
});

export const siteImageResponseSchema = z
  .object({
    fileId: z.uuid(),
    /** The public, cacheable address of the re-encoded image: `/api/public/media/:id`. */
    url: z.string(),
  })
  .meta({ id: 'SiteImage' });

export type SiteImageResponse = z.infer<typeof siteImageResponseSchema>;

// ---------------------------------------------------------------------------------------------
// Management responses (M9 spec §5). They carry the panel-only sample markers (`isSample`,
// `sampleContent`); the public read API never returns them.
// ---------------------------------------------------------------------------------------------

const timestamp = z.iso.datetime({ offset: true });
const publicUrl = z
  .string()
  .nullable()
  .describe('The public, cacheable address of the image (`/api/public/media/:id`), or null');

export const siteSettingsSchema = z
  .object({
    activeCircuitYear: z.number().int(),
    heroHeadline: z.string().nullable(),
    heroSubline: z.string().nullable(),
    heroImageFileId: z.uuid().nullable(),
    heroImageUrl: publicUrl,
    aboutText: z.string().nullable().describe('Limited Markdown (M8-D5), up to 2000 characters'),
    aboutImageFileId: z.uuid().nullable(),
    aboutImageUrl: publicUrl,
    aboutNumbers: z.array(z.object({ label: z.string(), value: z.string() })),
    instagramUrl: z.string().nullable(),
    whatsapp: z.string().nullable(),
    openingHours: z.string().nullable(),
    directionsNote: z.string().nullable(),
    mapUrl: z.string().nullable(),
    showRaces: z.boolean(),
    showAbout: z.boolean(),
    showPartners: z.boolean(),
    showNews: z.boolean(),
    showEvents: z.boolean(),
    sampleContent: z
      .boolean()
      .describe('True while the texts or photos are the demo content (panel shows "Exemplo")'),
    updatedAt: timestamp,
  })
  .meta({ id: 'SiteSettings' });
export type SiteSettingsDto = z.infer<typeof siteSettingsSchema>;

export const siteRaceSchema = z
  .object({
    id: z.uuid(),
    circuitYear: z.number().int(),
    title: z.string(),
    raceDate: z.string().describe('YYYY-MM-DD'),
    city: z.string(),
    place: z.string().nullable(),
    imageFileId: z.uuid().nullable(),
    imageUrl: publicUrl,
    registrationUrl: z.string().nullable(),
    note: z.string().nullable(),
    status: z
      .enum(SITE_RACE_STATUSES)
      .describe('How the site shows the card: open (Inscreva-se), soon, closed'),
    isSample: z.boolean().describe('True while the race is demo content'),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
  .meta({ id: 'SiteRace' });
export type SiteRaceDto = z.infer<typeof siteRaceSchema>;

export const siteRacesQuerySchema = z.object({
  year: z.coerce
    .number()
    .int()
    .min(SITE_CIRCUIT_YEAR_MIN)
    .max(SITE_CIRCUIT_YEAR_MAX)
    .optional()
    .describe('The circuit year; the active year when omitted'),
});

export const siteRacesListSchema = z
  .object({
    year: z.number().int(),
    activeYear: z.number().int(),
    years: z.array(z.number().int()).describe('Years that have races, and the active year'),
    items: z.array(siteRaceSchema),
  })
  .meta({ id: 'SiteRacesList' });
export type SiteRacesListDto = z.infer<typeof siteRacesListSchema>;

export const siteRacesCopiedSchema = z
  .object({ items: z.array(siteRaceSchema) })
  .meta({ id: 'SiteRacesCopied' });

export const siteIdParamsSchema = z.object({ id: z.uuid() });

export const sitePartnerSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(SITE_PARTNER_KINDS),
    name: z.string(),
    logoFileId: z.uuid().nullable(),
    logoUrl: publicUrl,
    linkUrl: z.string().nullable(),
    position: z.number().int().describe('0-based, contiguous inside the kind'),
    active: z.boolean(),
    isSample: z.boolean().describe('True while the partner is demo content'),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
  .meta({ id: 'SitePartner' });
export type SitePartnerDto = z.infer<typeof sitePartnerSchema>;

export const sitePartnersListSchema = z
  .object({ items: z.array(sitePartnerSchema) })
  .meta({ id: 'SitePartnersList' });
export type SitePartnersListDto = z.infer<typeof sitePartnersListSchema>;
