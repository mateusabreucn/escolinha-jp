import { attendanceSettingsBodySchema } from '@escolinha/shared';
import { z } from 'zod';
import { noNul } from '../../http/schemas.js';

/** `PATCH /settings/attendance`: the shared schema, so the panel's form validates the same. */
export const updateAttendanceSettingsBodySchema = attendanceSettingsBodySchema;

/** Configurações → "Frequência e avisos" (M6-D23). */
export const attendanceSettingsSchema = z
  .object({
    /** Below this whole percentage an athlete is flagged (1–100). */
    lowAttendanceThreshold: z.number().int(),
    /** The flag applies only with at least this many expected days (1–31). */
    lowAttendanceMinDays: z.number().int(),
    /** "E-mail de avisos da gestão"; null: the monthly report is not sent (M6-D21). */
    noticeEmail: z.string().nullable(),
  })
  .meta({ id: 'AttendanceSettings' });

const clubText = (max: number) => z.string().trim().max(max);

/** `PATCH /settings/competitions` (M7-D31): what changes; an empty value clears it. */
export const updateCompetitionSettingsBodySchema = z
  .strictObject({
    /** The club's code in the CBAt registration system. */
    cbatClubCode: clubText(20).optional(),
    /** The club's acronym on result sheets (N14). */
    cbatClubAcronym: clubText(15).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo.' });
export type CompetitionSettingsBody = z.infer<typeof updateCompetitionSettingsBodySchema>;

const storedTemplateSchema = z.object({
  name: z.string(),
  uploadedAt: z.iso.datetime(),
});

/** Configurações → Competições (M7-D31). */
export const competitionSettingsSchema = z
  .object({
    cbatClubCode: z.string().nullable(),
    cbatClubAcronym: z.string().nullable(),
    /** The default travel authorization term; null until management uploads one. */
    travelTemplate: storedTemplateSchema.nullable(),
  })
  .meta({ id: 'CompetitionSettings' });

export const putTravelTemplateBodySchema = z.object({
  file: z.file().describe('A PDF of at most 10 MB; the type is read from the content'),
});

export const travelTemplateContentSchema = z.file().describe('The PDF, served inline');

const clearableFoundationText = (max: number) =>
  z
    .union([
      noNul(z.string().trim().max(max)).transform((value) => (value === '' ? null : value)),
      z.null(),
    ])
    .optional();

/** Same phone rule as the public enrollment form: max 30 chars, digits/separators, 10–11 digits; empty/null clears. */
const clearableFoundationPhone = z
  .union([
    noNul(z.string().max(30))
      .transform((value) => value.trim())
      .refine(
        (value) => value === '' || /^[\d\s().+-]+$/.test(value),
        'must contain only digits and separators',
      )
      .refine((value) => {
        if (value === '') return true;
        const digits = value.replace(/\D/g, '');
        return digits.length === 10 || digits.length === 11;
      }, 'invalid phone')
      .transform((value) => (value === '' ? null : value)),
    z.null(),
  ])
  .optional();

const clearableFoundationEmail = z
  .union([
    noNul(z.string().trim().max(120))
      .transform((value) => (value === '' ? null : value.toLowerCase()))
      .pipe(z.email().nullable()),
    z.null(),
  ])
  .optional();

/** `PATCH /settings/foundation` (M9-D4/D11): public identity/contact fields; every field except `name` can be cleared. */
export const updateFoundationSettingsBodySchema = z.strictObject({
  name: noNul(z.string().trim().min(1).max(120)).optional(),
  address: clearableFoundationText(300),
  phone: clearableFoundationPhone,
  email: clearableFoundationEmail,
});
export type FoundationSettingsBody = z.infer<typeof updateFoundationSettingsBodySchema>;

/** Configurações → Fundação (M9-D4/D11). CNPJ is never exposed here. */
export const foundationSettingsSchema = z
  .object({
    name: z.string().nullable(),
    address: z.string().nullable(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
  })
  .meta({ id: 'FoundationSettings' });
