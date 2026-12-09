import {
  competitionResultBodySchema,
  competitionResultUpdateSchema,
  MARK_AUTHORS,
  MEASUREMENTS,
  MEDALS,
  QUALIFICATION_KINDS,
  RESULT_PHASES,
  RESULT_STATUSES,
  resultAttemptsSchema,
  TIMING_METHODS,
} from '@escolinha/shared';
import { z } from 'zod';

export const createResultBodySchema = competitionResultBodySchema;
export const updateResultBodySchema = competitionResultUpdateSchema;

export const resultIdParamsSchema = z.object({ id: z.uuid() });

/** One result as the caller may read it (M7-D17, D18). */
export const competitionResultSchema = z
  .object({
    id: z.uuid(),
    participationId: z.uuid(),
    athleteId: z.uuid(),
    athleteName: z.string(),
    discipline: z.object({ id: z.uuid(), name: z.string(), measurement: z.enum(MEASUREMENTS) }),
    /** The category competed in. */
    category: z.object({ id: z.uuid(), name: z.string() }).nullable(),
    phase: z.enum(RESULT_PHASES),
    /** The Rio Verde day it happened: the one set, else the event's first day (DEV-255). */
    resultDate: z.iso.date(),
    heatNumber: z.number().int().nullable(),
    lane: z.number().int().nullable(),
    bib: z.string().nullable(),
    position: z.number().int().nullable(),
    status: z.enum(RESULT_STATUSES),
    /** As typed; `markValue` is milliseconds, millimetres or points. */
    mark: z.string().nullable(),
    markValue: z.number().nullable(),
    timing: z.enum(TIMING_METHODS).nullable(),
    /** Metres per second. */
    wind: z.number().nullable(),
    dqRule: z.string().nullable(),
    qualification: z.enum(QUALIFICATION_KINDS).nullable(),
    points: z.number().int().nullable(),
    attempts: resultAttemptsSchema.nullable(),
    notes: z.string().nullable(),
    /** Derived from position, status and phase, never stored. */
    medal: z.enum(MEDALS).nullable(),
    enteredAs: z.enum(MARK_AUTHORS),
    /** The caller may change and delete it now. */
    canEdit: z.boolean(),
  })
  .meta({ id: 'CompetitionResult' });

/** By athlete name, phase and discipline, never by mark (M7-D27). */
export const eventResultsSchema = z
  .object({ results: z.array(competitionResultSchema) })
  .meta({ id: 'EventResults' });

export type CompetitionResultView = z.infer<typeof competitionResultSchema>;
export type EventResults = z.infer<typeof eventResultsSchema>;
