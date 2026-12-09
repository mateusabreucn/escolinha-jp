import { z } from 'zod';
import { BRAZILIAN_STATES } from '../address/states.js';
import { optionalText, requiredText } from '../trainings/content.js';
import {
  COMPETITION_LEVELS,
  MARK_CONTEXTS,
  QUALIFICATION_KINDS,
  RESULT_PHASES,
  RESULT_STATUSES,
  TIMING_METHODS,
  TRAINING_MARK_REVIEW_ACTIONS,
  type MarkContext,
  type ResultStatus,
} from './labels.js';
import { parseMark } from './mark.js';
import { parseWind } from './wind.js';

// A mark and the result's wind travel as typed: the API reads them with `parseMark` (it needs the
// discipline's measurement) and `parseWind`, to answer `invalid_mark` and `invalid_wind`. The rules
// with their own error codes are the `…Problem` functions, which an edit applies to the merged row.

/** Most characters of a typed mark, as in a training answer. */
const MAX_MARK_LENGTH = 50;
const MAX_WIND_LENGTH = 10;
const MAX_NOTES_LENGTH = 500;
/** Most tries of a horizontal jump or a throw (M7-D17). */
const MAX_ATTEMPTS = 6;
/** Most heights of a vertical jump. */
const MAX_HEIGHTS = 30;

const mark = requiredText(MAX_MARK_LENGTH);
const wind = requiredText(MAX_WIND_LENGTH);
const position = z.number().int().min(1).max(999);
const timing = z.enum(TIMING_METHODS);

// Attempts are stored as typed, inside one JSON column, so they are checked here.
const attemptMark = mark.refine((text) => parseMark(text, 'distance').ok, 'invalid_mark');
const attemptWind = wind.refine((text) => parseWind(text).ok, 'invalid_wind').optional();

const horizontalAttempt = z.discriminatedUnion('outcome', [
  z.strictObject({ outcome: z.literal('mark'), mark: attemptMark, wind: attemptWind }),
  z.strictObject({ outcome: z.literal('foul'), wind: attemptWind }),
  z.strictObject({ outcome: z.literal('pass'), wind: attemptWind }),
]);

const verticalAttempt = z.strictObject({
  height: attemptMark,
  /** Up to three tries at the height: `O` cleared, `X` failed, `–` passed. */
  sequence: z.string().regex(/^[OX–-]{1,3}$/),
});

export const resultAttemptsSchema = z.union([
  z.array(horizontalAttempt).max(MAX_ATTEMPTS),
  z.array(verticalAttempt).max(MAX_HEIGHTS),
]);
export type ResultAttempts = z.infer<typeof resultAttemptsSchema>;

const resultFields = {
  disciplineId: z.uuid(),
  /** Absent: the athlete's category in the event's year. */
  categoryId: z.uuid().nullish(),
  phase: z.enum(RESULT_PHASES),
  /** Absent or null: the event's first day. The API checks it is one of the event's days. */
  resultDate: z.iso.date().nullish(),
  heatNumber: z.number().int().min(1).max(99).nullish(),
  lane: z.number().int().min(1).max(20).nullish(),
  bib: optionalText(10),
  position: position.nullish(),
  mark: mark.nullish(),
  timing: timing.nullish(),
  wind: wind.nullish(),
  dqRule: optionalText(20),
  qualification: z.enum(QUALIFICATION_KINDS).nullish(),
  points: z.number().int().min(0).max(99_999).nullish(),
  attempts: resultAttemptsSchema.nullish(),
  notes: optionalText(MAX_NOTES_LENGTH),
};

const someField = (body: object) => Object.keys(body).length > 0;
const SOME_FIELD = { message: 'Informe ao menos um campo.' };

/** The body of `POST /participations/:id/results` (M7-D17). */
export const competitionResultBodySchema = z.object({
  ...resultFields,
  status: z.enum(RESULT_STATUSES).default('ok'),
});
export type CompetitionResultBody = z.infer<typeof competitionResultBodySchema>;

/** The body of `PATCH /competition-results/:id`: only what changes; `null` clears. */
export const competitionResultUpdateSchema = z
  .object({ ...resultFields, status: z.enum(RESULT_STATUSES) })
  .partial()
  .refine(someField, SOME_FIELD);
export type CompetitionResultUpdate = z.infer<typeof competitionResultUpdateSchema>;

/** Status `ok` needs a mark or a position; any other has no mark; a rule number is for `dq`. */
export function resultStatusProblem(result: {
  status: ResultStatus;
  mark?: string | null;
  position?: number | null;
  dqRule?: string | null;
}): 'result_status_conflict' | null {
  const hasMark = Boolean(result.mark);
  const conflict =
    (result.status === 'ok' ? !hasMark && result.position == null : hasMark) ||
    (result.status !== 'dq' && Boolean(result.dqRule));
  return conflict ? 'result_status_conflict' : null;
}

const personalMarkFields = {
  disciplineId: z.uuid(),
  date: z.iso.date(),
  context: z.enum(MARK_CONTEXTS),
  mark,
  timing: timing.nullish(),
  wind: wind.nullish(),
  competitionName: optionalText(120),
  level: z.enum(COMPETITION_LEVELS).nullish(),
  city: optionalText(80),
  state: z.enum(BRAZILIAN_STATES).nullish(),
  position: position.nullish(),
  notes: optionalText(MAX_NOTES_LENGTH),
};

const COMPETITION_ONLY = ['competitionName', 'level', 'city', 'state', 'position'] as const;

/** The body of `POST /athletes/:id/personal-marks` (M7-D19). */
export const personalMarkBodySchema = z.object(personalMarkFields).superRefine((body, ctx) => {
  if (body.context !== 'training') return;
  for (const field of COMPETITION_ONLY) {
    if (body[field] != null && body[field] !== '') {
      ctx.addIssue({
        code: 'custom',
        path: [field],
        message: 'only a competition mark has competition data',
      });
    }
  }
});
export type PersonalMarkBody = z.infer<typeof personalMarkBodySchema>;

/**
 * The body of `PATCH /personal-marks/:id`: only what changes; `null` clears. When the merged context
 * is `training`, the API clears the competition data.
 */
export const personalMarkUpdateSchema = z
  .object(personalMarkFields)
  .partial()
  .refine(someField, SOME_FIELD);
export type PersonalMarkUpdate = z.infer<typeof personalMarkUpdateSchema>;

/** The rules of a personal mark that have their own error codes. `today` is Rio Verde's day. */
export function personalMarkProblem(
  row: { context: MarkContext; date: string; competitionName?: string | null },
  today: string,
): 'date_in_future' | 'competition_name_required' | null {
  if (row.date > today) return 'date_in_future';
  if (row.context === 'competition' && !row.competitionName) return 'competition_name_required';
  return null;
}

/** The body of `PUT /feedback/:feedbackId/items/:itemId/sets/:setNumber/review` (M7-D22). */
export const trainingMarkReviewBodySchema = z
  .object({
    action: z.enum(TRAINING_MARK_REVIEW_ACTIONS),
    /** The corrected mark, only for `correct`. */
    mark: mark.optional(),
    reason: requiredText(300),
    /** The stored value the reviewer saw. */
    expectedValue: z.number().positive(),
  })
  .superRefine((body, ctx) => {
    if ((body.action === 'correct') !== (body.mark !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['mark'],
        message: 'a correction, and only a correction, has a mark',
      });
    }
  });
export type TrainingMarkReviewBody = z.infer<typeof trainingMarkReviewBodySchema>;
