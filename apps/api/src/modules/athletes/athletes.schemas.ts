import {
  ATHLETE_STATUSES,
  BLOOD_TYPES,
  brazilianStateSchema,
  CBAT_NUMBER_MAX_LENGTH,
  GUARDIAN_RELATIONSHIPS,
  isValidCpf,
  SEXES,
} from '@escolinha/shared';
import { z } from 'zod';
import { noNul } from '../../http/schemas.js';
import { auditChangeSchema, decodeCursor } from '../audit/audit.schemas.js';

export const athleteIdParamsSchema = z.object({ id: z.uuid() });
export const athleteModalityParamsSchema = z.object({ id: z.uuid(), modalityId: z.uuid() });
export const athleteGuardianParamsSchema = z.object({ id: z.uuid(), personId: z.uuid() });

const refSchema = z.object({ id: z.uuid(), name: z.string() });

// List

export const athleteListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  /** Part of the name, the CPF (punctuation ignored) or the registration number (`#001` or `1`). */
  search: noNul(z.string().trim().max(120)).optional(),
  /** A current modality; a parent modality also matches its children. */
  modalityId: z.uuid().optional(),
  technicalLevelId: z.uuid().optional(),
  /** The computed category (M4-D14) in the current year. */
  categoryId: z.uuid().optional(),
  status: z.enum(ATHLETE_STATUSES).optional(),
});

/** One row of the "Atletas" list. No CPF, contact, health or socioeconomic field. */
export const athleteSummarySchema = z
  .object({
    id: z.uuid(),
    /** Shown as `#001` (`formatRegistration`). */
    registrationNumber: z.number().int(),
    fullName: z.string(),
    birthDate: z.iso.date().nullable(),
    /** Computed from the birth year (M4-D14), never stored; null when no active category fits. */
    category: refSchema.nullable(),
    technicalLevel: refSchema.nullable(),
    status: z.enum(ATHLETE_STATUSES),
  })
  .meta({ id: 'AthleteSummary' });

export const athleteListSchema = z
  .object({
    /** The full list: management and admin. */
    view: z.literal('full'),
    athletes: z.array(athleteSummarySchema),
    page: z.number().int(),
    pageSize: z.number().int(),
    /** Athletes matching the filters, across all pages. */
    total: z.number().int(),
  })
  .meta({ id: 'AthleteList' });

/**
 * One row of a coach's "Atletas" list (M5-D1): a coached athlete. Its own type, so nothing from
 * the full row (CPF, RG, contact, registration number, birth date) can reach a coach.
 */
export const coachAthleteSummarySchema = z
  .object({
    id: z.uuid(),
    fullName: z.string(),
    /** The photo is served by `GET /athletes/:id/photo`. */
    hasPhoto: z.boolean(),
    category: refSchema.nullable(),
    technicalLevel: refSchema.nullable(),
    /** Current modalities, by name. */
    modalities: z.array(refSchema),
    status: z.enum(ATHLETE_STATUSES),
  })
  .meta({ id: 'CoachAthleteSummary' });

export const coachAthleteListSchema = z
  .object({
    /** A coach's list: only the athletes they coach (M5-D1). */
    view: z.literal('coach'),
    athletes: z.array(coachAthleteSummarySchema),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
  })
  .meta({ id: 'CoachAthleteList' });

/**
 * `GET /athletes`: the full list for management and admin, the coach list for a coach. The
 * serializer strips each body with the schema its `view` names.
 */
export const athleteListResponseSchema = z
  .discriminatedUnion('view', [athleteListSchema, coachAthleteListSchema])
  .meta({ id: 'AthleteListResponse' });

// Picker (M5-D2)

export const athletePickerQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  /** Part of the name; never a CPF or a registration number. */
  search: noNul(z.string().trim().max(120)).optional(),
  /** A current modality; a parent modality also matches its children. */
  modalityId: z.uuid().optional(),
  technicalLevelId: z.uuid().optional(),
  /** The computed category (M4-D14) in the current year. */
  categoryId: z.uuid().optional(),
});

/** One athlete in the picker: no contact, birth date, photo or status (M5-D2). */
export const athletePickerItemSchema = z
  .object({
    id: z.uuid(),
    fullName: z.string(),
    category: refSchema.nullable(),
    technicalLevel: refSchema.nullable(),
    /** Current modalities, by name. */
    modalities: z.array(refSchema),
  })
  .meta({ id: 'AthletePickerItem' });

export const athletePickerSchema = z
  .object({
    /** Active and on-leave athletes, by name. */
    athletes: z.array(athletePickerItemSchema),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
  })
  .meta({ id: 'AthletePicker' });

// Profile

const currentModalitySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** The parent modality, or null for a top-level one. */
  parentId: z.uuid().nullable(),
  startedAt: z.iso.date(),
});

/**
 * The profile tier: personal and sport data only (M4-D15). Health (blood type, allergies, medical
 * notes) and socioeconomic data have their own routes; the photo too.
 */
export const athleteProfileSchema = z
  .object({
    /** The full profile: management, admin, the athlete and linked guardians. */
    view: z.literal('full'),
    id: z.uuid(),
    registrationNumber: z.number().int(),
    status: z.enum(ATHLETE_STATUSES),
    enrolledAt: z.iso.date(),
    /** Set when the athlete becomes `inactive`. */
    leftAt: z.iso.date().nullable(),
    fullName: z.string(),
    /** Digits only. Locked: only management and admin change it. */
    cpf: z.string().nullable(),
    rg: z.string().nullable(),
    /** Locked: only management and admin change it. */
    birthDate: z.iso.date().nullable(),
    sex: z.enum(SEXES).nullable(),
    /** Digits only. */
    phone: z.string().nullable(),
    contactEmail: z.string().nullable(),
    /** Digits only. */
    addressZip: z.string().nullable(),
    addressStreet: z.string().nullable(),
    addressNumber: z.string().nullable(),
    addressComplement: z.string().nullable(),
    addressDistrict: z.string().nullable(),
    addressCity: z.string().nullable(),
    addressState: z.string().nullable(),
    schoolName: z.string().nullable(),
    schoolGrade: z.string().nullable(),
    shirtSize: z.string().nullable(),
    shortsSize: z.string().nullable(),
    shoeSize: z.number().int().nullable(),
    emergencyContactName: z.string().nullable(),
    /** Digits only. */
    emergencyContactPhone: z.string().nullable(),
    imageConsent: z.boolean(),
    category: refSchema.nullable(),
    technicalLevel: refSchema.nullable(),
    /** Current modalities only; ended ones are in the history. */
    modalities: z.array(currentModalitySchema),
  })
  .meta({ id: 'AthleteProfile' });

/**
 * The profile a coach reads for an athlete they coach (M5-D1): name, photo, birth date, sex,
 * category, level, modalities, status and phone. Its own type, never the full one: no CPF, RG,
 * contact email, address, school or sizes.
 */
export const coachAthleteProfileSchema = z
  .object({
    view: z.literal('coach'),
    id: z.uuid(),
    fullName: z.string(),
    /** The photo is served by `GET /athletes/:id/photo`. */
    hasPhoto: z.boolean(),
    birthDate: z.iso.date().nullable(),
    sex: z.enum(SEXES).nullable(),
    /** Digits only. */
    phone: z.string().nullable(),
    status: z.enum(ATHLETE_STATUSES),
    category: refSchema.nullable(),
    technicalLevel: refSchema.nullable(),
    modalities: z.array(currentModalitySchema),
  })
  .meta({ id: 'CoachAthleteProfile' });

/**
 * `GET /athletes/:id`: the full profile, or the coach profile for a coach on a coached athlete.
 * The serializer strips each body with the schema its `view` names.
 */
export const athleteProfileResponseSchema = z
  .discriminatedUnion('view', [athleteProfileSchema, coachAthleteProfileSchema])
  .meta({ id: 'AthleteProfileResponse' });

// Personal data update (M4-D16)

const hasNoNul = (value: string) => !value.includes('\u0000');
const NUL_MESSAGE = 'must not contain a null character';

const text = (max: number) => z.string().trim().min(1).max(max).refine(hasNoNul, NUL_MESSAGE);

/** Optional text: `null` or an empty string clears it. */
const clearableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine(hasNoNul, NUL_MESSAGE)
    .transform((value) => (value === '' ? null : value))
    .nullable();

const punctuatedDigits = z
  .string()
  .max(30)
  .regex(/^[\d\s().+-]+$/, 'must contain only digits and separators')
  .transform((value) => value.replace(/\D/g, ''));

const phone = punctuatedDigits.refine(
  (digits) => digits.length === 10 || digits.length === 11,
  'invalid phone',
);

/** Trimmed and lower-cased; `null` or an empty string clears it. */
const clearableEmail = z
  .string()
  .trim()
  .max(254)
  .refine(hasNoNul, NUL_MESSAGE)
  .transform((value) => (value === '' ? null : value.toLowerCase()))
  .pipe(z.email().nullable())
  .nullable();

const isoDay = (today: () => string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD')
    .refine((value) => {
      const parsed = new Date(`${value}T00:00:00Z`);
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
    }, 'invalid date')
    .refine((value) => value >= '1900-01-01', 'too far in the past')
    .refine((value) => value <= today(), 'cannot be in the future');

/** The fields of `PATCH /athletes/:id` that live on the person row. */
export const PERSON_FIELDS = [
  'fullName',
  'cpf',
  'rg',
  'birthDate',
  'sex',
  'phone',
  'contactEmail',
  'addressZip',
  'addressStreet',
  'addressNumber',
  'addressComplement',
  'addressDistrict',
  'addressCity',
  'addressState',
] as const;

/** The fields of `PATCH /athletes/:id` that live on the athlete row. */
export const ATHLETE_FIELDS = [
  'schoolName',
  'schoolGrade',
  'shirtSize',
  'shortsSize',
  'shoeSize',
  'emergencyContactName',
  'emergencyContactPhone',
  'imageConsent',
] as const;

/** Locked fields (system spec §3.3): only management and admin may send them. */
export const LOCKED_FIELDS = ['cpf', 'birthDate'] as const;

/**
 * `PATCH /athletes/:id`, with `today` the calendar day in Rio Verde (`YYYY-MM-DD`): only the
 * fields sent change. `cpf` and `birthDate` are locked: a caller who is not management or admin
 * must leave them out, or the request answers 403 `locked_field`. So must a guardian with
 * `contactEmail`, and a minor athlete with `imageConsent: true` about themself (M4-D23).
 * Health, socioeconomic data, the photo, level, modalities and status have their own routes.
 */
export const createUpdateAthleteBodySchema = (today: () => string) =>
  z
    .strictObject({
      fullName: text(120),
      /** Digits, with or without punctuation. Management and admin only. */
      cpf: punctuatedDigits.refine(isValidCpf, 'invalid CPF'),
      rg: clearableText(20),
      /** `YYYY-MM-DD`, not in the future. Management and admin only. */
      birthDate: isoDay(today),
      sex: z.enum(SEXES),
      phone,
      contactEmail: clearableEmail,
      addressZip: punctuatedDigits.refine((digits) => digits.length === 8, 'invalid CEP'),
      addressStreet: text(120),
      addressNumber: text(20),
      addressComplement: clearableText(60),
      addressDistrict: text(80),
      addressCity: text(80),
      /** One of the 27 UFs, upper case (`BRAZILIAN_STATES`); typed as a string for forms. */
      addressState: z
        .string()
        .describe('One of the 27 Brazilian UFs, upper case (BRAZILIAN_STATES)')
        .pipe(brazilianStateSchema),
      schoolName: clearableText(120),
      schoolGrade: clearableText(40),
      shirtSize: clearableText(10),
      shortsSize: clearableText(10),
      shoeSize: z.number().int().min(15).max(60).nullable(),
      emergencyContactName: text(120),
      emergencyContactPhone: phone,
      imageConsent: z.boolean(),
    })
    .partial()
    .refine((body) => Object.keys(body).length > 0, 'send at least one field');

export type UpdateAthleteBody = z.output<ReturnType<typeof createUpdateAthleteBodySchema>>;

// Health tier (M4-D15, M4-D19)

/** Health fields: in the audit by name only (M4-D19). The emergency contact is not one of them. */
export const HEALTH_SENSITIVE_FIELDS = ['bloodType', 'allergies', 'medicalNotes'] as const;

/** Every field of the health tier, as stored on the athlete row. */
export const HEALTH_FIELDS = [
  ...HEALTH_SENSITIVE_FIELDS,
  'emergencyContactName',
  'emergencyContactPhone',
] as const;

/**
 * The health tier: its own route and policy (`athleteHealth`), never part of the profile. The
 * emergency contact also appears in the profile, as before; it is not a sensitive field.
 */
export const athleteHealthSchema = z
  .object({
    bloodType: z.enum(BLOOD_TYPES).nullable(),
    allergies: z.string().nullable(),
    medicalNotes: z.string().nullable(),
    emergencyContactName: z.string().nullable(),
    /** Digits only. */
    emergencyContactPhone: z.string().nullable(),
  })
  .meta({ id: 'AthleteHealth' });

/**
 * `PUT /athletes/:id/health`: replaces the whole tier, so every field is sent. `null` or an empty
 * string clears an optional one; the emergency contact is required, as in the enrollment form.
 */
export const putAthleteHealthBodySchema = z.strictObject({
  bloodType: z.enum(BLOOD_TYPES).nullable(),
  allergies: clearableText(2000),
  medicalNotes: clearableText(2000),
  emergencyContactName: text(120),
  emergencyContactPhone: phone,
});

export type PutAthleteHealthBody = z.output<typeof putAthleteHealthBodySchema>;

// Socioeconomic tier (M4-D15, M4-D17, M4-D19)

/** The four socioeconomic fields (M4-D17); all sensitive (M4-D19). `extra` stays out in M4. */
export const SOCIOECONOMIC_FIELDS = [
  'familyIncomeRange',
  'householdSize',
  'schoolType',
  'socialProgram',
] as const;

/** The socioeconomic tier: its own route and policy (`athleteSocioeconomic`). Never coaches. */
export const athleteSocioeconomicSchema = z
  .object({
    familyIncomeRange: z.string().nullable(),
    householdSize: z.number().int().nullable(),
    schoolType: z.string().nullable(),
    socialProgram: z.boolean().nullable(),
  })
  .meta({ id: 'AthleteSocioeconomic' });

/**
 * `PUT /athletes/:id/socioeconomic`: replaces the four fields, with the enrollment form's limits.
 * Every field is sent; `null` (or an empty string) clears it. `extra` is not accepted.
 */
export const putAthleteSocioeconomicBodySchema = z.strictObject({
  familyIncomeRange: clearableText(100),
  householdSize: z.number().int().min(1).max(30).nullable(),
  schoolType: clearableText(40),
  socialProgram: z.boolean().nullable(),
});

export type PutAthleteSocioeconomicBody = z.output<typeof putAthleteSocioeconomicBodySchema>;

// CBAt data (M7-D30)

const cbatFields = {
  /** The CBAt registration number: digits, at most 12, unique among athletes. */
  cbatNumber: z.string().nullable(),
  /** Until when the CBAt inscription is valid. */
  cbatInscriptionValidUntil: z.iso.date().nullable(),
};

/** CBAt data with the SUS card number: management, admin, the athlete and linked guardians. */
export const athleteCbatSchema = z
  .object({
    view: z.literal('full'),
    ...cbatFields,
    /** 15 digits. Same rule as the CPF: never a coach. */
    susCardNumber: z.string().nullable(),
  })
  .meta({ id: 'AthleteCbat' });

/** What a coach reads for an athlete they coach: its own type, with no SUS card number. */
export const coachAthleteCbatSchema = z
  .object({ view: z.literal('coach'), ...cbatFields })
  .meta({ id: 'CoachAthleteCbat' });

/** `GET /athletes/:id/cbat`. The serializer strips each body with the schema its `view` names. */
export const athleteCbatResponseSchema = z
  .discriminatedUnion('view', [athleteCbatSchema, coachAthleteCbatSchema])
  .meta({ id: 'AthleteCbatResponse' });

/** Trimmed; `null` or an empty string clears the stored value. */
const clearable = <Output extends z.ZodType<string | null, string | null>>(value: Output) =>
  z
    .string()
    .trim()
    .max(40)
    .transform((text) => (text === '' ? null : text))
    .pipe(value)
    .nullable();

/**
 * `PATCH /athletes/:id/cbat`: only the fields sent change; `null` or an empty string clears one.
 * The SUS card number's 15 digits are checked by the service, which answers `invalid_sus_card`.
 */
export const updateAthleteCbatBodySchema = z
  .strictObject({
    /** Digits, at most 12. */
    cbatNumber: clearable(
      z
        .string()
        .regex(new RegExp(`^\\d{1,${CBAT_NUMBER_MAX_LENGTH}}$`), 'must contain only digits')
        .nullable(),
    ),
    /** `YYYY-MM-DD`; a past date records an expired inscription. */
    cbatInscriptionValidUntil: clearable(
      z.iso
        .date()
        .refine((day) => day >= '1900-01-01', 'too far in the past')
        .nullable(),
    ),
    /** 15 digits; spaces, dots and hyphens are accepted. */
    susCardNumber: clearable(z.string().nullable()),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'send at least one field');

export type UpdateAthleteCbatBody = z.output<typeof updateAthleteCbatBodySchema>;

// Photo (M4-D5)

/**
 * The multipart body of `PUT /athletes/:id/photo`, for the OpenAPI document only: the handler
 * reads the one file part itself.
 */
export const putAthletePhotoBodySchema = z.object({
  photo: z.file().describe('JPEG, PNG or WEBP, at most 5 MB; the type is read from the content'),
});

export const athletePhotoContentSchema = z.file().describe('The photo, served inline');

// Sport data (management and admin)

export const setLevelBodySchema = z.object({ technicalLevelId: z.uuid() });
export const addModalityBodySchema = z.object({ modalityId: z.uuid() });
export const setStatusBodySchema = z.object({
  /** `inactive` sets `leftAt` to today; leaving `inactive` clears it. */
  status: z.enum(ATHLETE_STATUSES),
});

// History

export const athleteHistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z
    .string()
    .max(24)
    .refine((cursor) => decodeCursor(cursor) !== null, 'invalid cursor')
    .optional(),
});

/**
 * One audit entry about the athlete, their person or their guardian links. Sensitive fields are
 * names only (`kind: redacted`). No client IP: that is for the admin audit report.
 */
export const athleteHistoryEntrySchema = z
  .object({
    id: z.number().int(),
    createdAt: z.iso.datetime(),
    action: z.string(),
    /** `athlete` (the athlete row), `athlete_guardian` (guardian links) or `person`. */
    entity: z.string(),
    entityId: z.string().nullable(),
    actor: z.object({ userId: z.uuid(), fullName: z.string() }).nullable(),
    changes: z.array(auditChangeSchema),
  })
  .meta({ id: 'AthleteHistoryEntry' });

export const athleteHistorySchema = z
  .object({
    entries: z.array(athleteHistoryEntrySchema),
    /** Pass as `cursor` for the next (older) page; `null` on the last page. */
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'AthleteHistory' });

// Guardians (M4-D8, M4-D9, M4-D10, M4-D22, M4-D24)

/** A person's login: `none` when they have no user yet. */
export const LOGIN_STATUSES = ['none', 'invited', 'active', 'inactive'] as const;

/** One guardian of an athlete, as the "Responsáveis" tab shows them. No CPF. */
export const guardianSchema = z
  .object({
    personId: z.uuid(),
    fullName: z.string(),
    relationship: z.enum(GUARDIAN_RELATIONSHIPS),
    /** At most one per athlete; none after the primary guardian is removed. */
    isPrimary: z.boolean(),
    /** Digits only. */
    phone: z.string().nullable(),
    contactEmail: z.string().nullable(),
    loginStatus: z.enum(LOGIN_STATUSES),
  })
  .meta({ id: 'Guardian' });

export const guardianListSchema = z
  .object({
    /** The full list: management, admin, the athlete and linked guardians. */
    view: z.literal('full'),
    /** The primary guardian first, then by name. */
    guardians: z.array(guardianSchema),
  })
  .meta({ id: 'GuardianList' });

/** A guardian as a coach sees them (M5-D1): name, relationship and phone, to call the family. */
export const coachGuardianSchema = z
  .object({
    personId: z.uuid(),
    fullName: z.string(),
    relationship: z.enum(GUARDIAN_RELATIONSHIPS),
    /** Digits only. */
    phone: z.string().nullable(),
  })
  .meta({ id: 'CoachGuardian' });

export const coachGuardianListSchema = z
  .object({
    view: z.literal('coach'),
    /** The primary guardian first, then by name. */
    guardians: z.array(coachGuardianSchema),
  })
  .meta({ id: 'CoachGuardianList' });

/**
 * `GET /athletes/:id/guardians`: the full list, or the coach list for a coach on a coached
 * athlete. The serializer strips each body with the schema its `view` names.
 */
export const guardianListResponseSchema = z
  .discriminatedUnion('view', [guardianListSchema, coachGuardianListSchema])
  .meta({ id: 'GuardianListResponse' });

/**
 * `POST /athletes/:id/guardians`. The person is matched by CPF: an existing person is linked as
 * stored and never overwritten (M4-D8), so `fullName`, `phone` and `contactEmail` are used only
 * to create a new person.
 */
export const linkGuardianBodySchema = z.strictObject({
  /** Digits, with or without punctuation. */
  cpf: punctuatedDigits.refine(isValidCpf, 'invalid CPF'),
  relationship: z.enum(GUARDIAN_RELATIONSHIPS),
  /** `true` clears the current primary guardian in the same transaction. */
  isPrimary: z.boolean().default(false),
  fullName: text(120),
  phone: phone.optional(),
  contactEmail: z
    .string()
    .trim()
    .max(254)
    .refine(hasNoNul, NUL_MESSAGE)
    .transform((value) => (value === '' ? undefined : value.toLowerCase()))
    .pipe(z.email().optional())
    .optional(),
});

export type LinkGuardianBody = z.output<typeof linkGuardianBodySchema>;

export const guardianLinkResultSchema = z
  .object({
    /** `existing`: a person with this CPF was already stored and was linked as stored. */
    match: z.enum(['new', 'existing']),
    guardian: guardianSchema,
  })
  .meta({ id: 'GuardianLinkResult' });

/**
 * `PATCH /athletes/:id/guardians/:personId`: `isPrimary: true` clears the current primary.
 * `contactEmail` and `phone` correct the guardian's person, so they change for every athlete this
 * person is linked to (M4-D26); the login email is never touched.
 */
export const updateGuardianBodySchema = z
  .strictObject({
    relationship: z.enum(GUARDIAN_RELATIONSHIPS),
    isPrimary: z.boolean(),
    contactEmail: clearableEmail,
    phone,
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'send at least one field');

export type UpdateGuardianBody = z.output<typeof updateGuardianBodySchema>;

/** A login invite sent to a guardian or an adult athlete (M4-D9, M4-D24). */
export const loginInviteResultSchema = z
  .object({
    loginStatus: z.literal('invited'),
    /** The login email the invite went to. */
    email: z.string(),
    /** `true` when the person was already invited and got a fresh invite. */
    resent: z.boolean(),
  })
  .meta({ id: 'LoginInviteResult' });
