import { z } from 'zod';
import { brazilianStateSchema } from '../address/states.js';
import { isMinorOn } from '../athletes/age.js';
import { GUARDIAN_RELATIONSHIPS, SEXES } from '../athletes/labels.js';
import { isValidCpf } from '../cpf.js';

/** Most guardians one enrollment may list (M4 spec §4.1). */
export const MAX_ENROLLMENT_GUARDIANS = 3;
/** Most modalities of interest one enrollment may list. */
export const MAX_ENROLLMENT_MODALITIES = 20;

export const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

const SAO_PAULO_DAY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The calendar day (`YYYY-MM-DD`) in Rio Verde at `now`, so a late-evening submission counts for its local day. */
function localDay(now: Date): string {
  const parts = Object.fromEntries(
    SAO_PAULO_DAY.formatToParts(now).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// Postgres text cannot store the null character; reject it before it reaches the database.
const hasNoNul = (value: string) => !value.includes('\u0000');
const NUL_MESSAGE = 'must not contain a null character';

/** Required text: trimmed, 1..max characters, no null character. */
const text = (max: number) => z.string().trim().min(1).max(max).refine(hasNoNul, NUL_MESSAGE);

/** Optional text: trimmed; an empty value becomes `undefined`. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine(hasNoNul, NUL_MESSAGE)
    .transform((value) => (value === '' ? undefined : value))
    .optional();

const optionalEmail = z
  .string()
  .trim()
  .max(254)
  .refine(hasNoNul, NUL_MESSAGE)
  .transform((value) => (value === '' ? undefined : value.toLowerCase()))
  .pipe(z.email().optional())
  .optional();

/** Digits and the usual separators only; stored as digits. */
const punctuatedDigits = z
  .string()
  .max(30)
  .regex(/^[\d\s().+-]+$/, 'must contain only digits and separators')
  .transform((value) => value.replace(/\D/g, ''));

const cpf = punctuatedDigits.refine(isValidCpf, 'invalid CPF');

/** Brazilian phone with area code: 10 or 11 digits, stored as digits. */
const phone = punctuatedDigits.refine(
  (digits) => digits.length === 10 || digits.length === 11,
  'invalid phone',
);

const zip = punctuatedDigits.refine((digits) => digits.length === 8, 'invalid CEP');

const guardianSchema = z.object({
  fullName: text(120),
  cpf,
  relationship: z.enum(GUARDIAN_RELATIONSHIPS),
  phone,
  email: optionalEmail,
});

/**
 * The public enrollment form (M4 spec §4.1), validated by the API and the panel with this one
 * schema. The rules that depend on the submission date (minor needs a guardian, birth date not
 * in the future) use the calendar day of `now()` in America/Sao_Paulo.
 */
export function createEnrollmentFormSchema(now: () => Date) {
  const today = () => localDay(now());

  const birthDate = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD')
    .refine((value) => {
      const parsed = new Date(`${value}T00:00:00Z`);
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
    }, 'invalid date')
    .refine((value) => value >= '1900-01-01', 'too far in the past')
    .refine((value) => value <= today(), 'cannot be in the future');

  return z
    .object({
      athlete: z.object({
        fullName: text(120),
        cpf,
        rg: optionalText(20),
        birthDate,
        sex: z.enum(SEXES),
        phone,
        email: optionalEmail,
      }),
      address: z.object({
        zip,
        street: text(120),
        number: text(20),
        complement: optionalText(60),
        district: text(80),
        city: text(80),
        // Input stays a string, so a form can start empty; the output is a UF.
        state: z
          .string()
          .describe('One of the 27 Brazilian UFs, upper case (BRAZILIAN_STATES)')
          .pipe(brazilianStateSchema),
      }),
      school: z.object({ name: optionalText(120), grade: optionalText(40) }).default({}),
      health: z
        .object({
          bloodType: z.enum(BLOOD_TYPES).optional(),
          allergies: optionalText(2000),
          medicalNotes: optionalText(2000),
        })
        .default({}),
      emergencyContact: z.object({ name: text(120), phone }),
      sizes: z
        .object({
          shirt: optionalText(10),
          shorts: optionalText(10),
          shoe: z.number().int().min(15).max(60).optional(),
        })
        .default({}),
      modalityIds: z
        .array(z.uuid())
        .max(MAX_ENROLLMENT_MODALITIES)
        .refine((ids) => new Set(ids).size === ids.length, 'must not repeat a modality')
        .default([]),
      imageConsent: z.boolean(),
      dataConsent: z.literal(true),
      guardians: z.array(guardianSchema).max(MAX_ENROLLMENT_GUARDIANS).default([]),
      socioeconomic: z
        .object({
          familyIncomeRange: optionalText(100),
          householdSize: z.number().int().min(1).max(30).optional(),
          schoolType: optionalText(40),
          socialProgram: z.boolean().optional(),
        })
        .default({}),
    })
    .superRefine((form, ctx) => {
      if (form.guardians.length === 0 && isMinorOn(form.athlete.birthDate, today())) {
        ctx.addIssue({
          code: 'custom',
          path: ['guardians'],
          message: 'a minor needs at least one guardian',
        });
      }

      const seen = new Set<string>([form.athlete.cpf]);
      form.guardians.forEach((guardian, index) => {
        if (seen.has(guardian.cpf)) {
          ctx.addIssue({
            code: 'custom',
            path: ['guardians', index, 'cpf'],
            message: 'CPF already used in this enrollment',
          });
        }
        seen.add(guardian.cpf);
      });
    });
}

/** The schema the API and the panel use: it reads the clock at each parse, so a long-running server never goes stale. */
export const enrollmentFormSchema = createEnrollmentFormSchema(() => new Date());

export type EnrollmentForm = z.output<ReturnType<typeof createEnrollmentFormSchema>>;
export type EnrollmentFormInput = z.input<ReturnType<typeof createEnrollmentFormSchema>>;
