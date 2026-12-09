import type {
  CompetitionResult,
  PatchApiCompetitionResultsByIdData,
  PostApiParticipationsByIdResultsData,
} from '@escolinha/api-client';
import {
  formatWind,
  parseMark,
  parseWind,
  type AttemptOutcome,
  type Measurement,
  type QualificationKind,
  type ResultPhase,
  type ResultStatus,
  type TimingMethod,
} from '@escolinha/shared';

type CreateBody = PostApiParticipationsByIdResultsData['body'];
type UpdateBody = PatchApiCompetitionResultsByIdData['body'];
type Attempts = NonNullable<CreateBody['attempts']>;

export const MAX_ATTEMPTS = 6;
export const MAX_HEIGHTS = 30;

/** One try as the form holds it: a jump or throw uses `outcome`, a vertical jump `height`. */
export interface AttemptDraft {
  outcome: AttemptOutcome;
  mark: string;
  wind: string;
  height: string;
  sequence: string;
}

export const emptyAttempt: AttemptDraft = {
  outcome: 'mark',
  mark: '',
  wind: '',
  height: '',
  sequence: '',
};

/** The form: every field as text, `''` meaning none. */
export interface ResultDraft {
  participationId: string;
  disciplineId: string;
  phase: ResultPhase | '';
  /** The day it happened, `YYYY-MM-DD`: one of the event's days. */
  resultDate: string;
  status: ResultStatus;
  mark: string;
  position: string;
  heatNumber: string;
  lane: string;
  bib: string;
  wind: string;
  timing: TimingMethod | '';
  qualification: QualificationKind | '';
  categoryId: string;
  dqRule: string;
  points: string;
  notes: string;
  attempts: AttemptDraft[];
}

/** Which fields the chosen discipline has. */
export interface DisciplineTraits {
  measurement: Measurement;
  windMeasured: boolean;
}

export const hasAttempts = (measurement: Measurement) =>
  measurement === 'distance' || measurement === 'height';

/** A stored wind as it is typed: `+1,8`. */
const windText = (wind: number) => formatWind(wind).replace(' m/s', '');

const text = (value: string | number | null) => (value === null ? '' : String(value));

function attemptDrafts(attempts: CompetitionResult['attempts']): AttemptDraft[] {
  return (attempts ?? []).map((attempt) => ({ ...emptyAttempt, ...attempt }));
}

/** The form of a new result, on `firstDay` of the event, or of the stored row. */
export function draftOf(row: CompetitionResult | null, firstDay: string): ResultDraft {
  return {
    participationId: row?.participationId ?? '',
    disciplineId: row?.discipline.id ?? '',
    phase: row?.phase ?? '',
    resultDate: row?.resultDate ?? firstDay,
    status: row?.status ?? 'ok',
    mark: row?.mark ?? '',
    position: text(row?.position ?? null),
    heatNumber: text(row?.heatNumber ?? null),
    lane: text(row?.lane ?? null),
    bib: row?.bib ?? '',
    wind: row && row.wind !== null ? windText(row.wind) : '',
    timing: row?.timing ?? '',
    qualification: row?.qualification ?? '',
    categoryId: row?.category?.id ?? '',
    dqRule: row?.dqRule ?? '',
    points: text(row?.points ?? null),
    notes: row?.notes ?? '',
    attempts: attemptDrafts(row?.attempts ?? null),
  };
}

const orNull = (value: string) => value.trim() || null;
const numberOrNull = (value: string) => (value.trim() === '' ? null : Number(value));

function attemptsOf(drafts: AttemptDraft[], traits: DisciplineTraits): Attempts | null {
  // Only a field event has any: changing the kind of discipline empties them.
  if (drafts.length === 0) return null;
  if (traits.measurement === 'height') {
    return drafts.map((draft) => ({
      height: draft.height.trim(),
      sequence: draft.sequence.trim(),
    }));
  }
  return drafts.map((draft) => {
    const wind = traits.windMeasured ? draft.wind.trim() : '';
    const reading = wind ? { wind } : {};
    return draft.outcome === 'mark'
      ? { outcome: draft.outcome, mark: draft.mark.trim(), ...reading }
      : { outcome: draft.outcome, ...reading };
  });
}

/**
 * Every field as the API takes it. What the discipline or the status does not have is `null`, so
 * an edit clears it: the API checks the merged row and would refuse a leftover (DEV-230).
 */
function fields(draft: ResultDraft, traits: DisciplineTraits) {
  return {
    disciplineId: draft.disciplineId,
    phase: draft.phase as ResultPhase,
    resultDate: draft.resultDate,
    status: draft.status,
    mark: draft.status === 'ok' ? orNull(draft.mark) : null,
    position: numberOrNull(draft.position),
    heatNumber: numberOrNull(draft.heatNumber),
    lane: numberOrNull(draft.lane),
    bib: orNull(draft.bib),
    wind: traits.windMeasured ? orNull(draft.wind) : null,
    timing: traits.measurement === 'time' ? draft.timing || null : null,
    qualification: draft.qualification || null,
    categoryId: draft.categoryId || null,
    dqRule: draft.status === 'dq' ? orNull(draft.dqRule) : null,
    points: traits.measurement === 'points' ? null : numberOrNull(draft.points),
    notes: orNull(draft.notes),
    attempts: attemptsOf(draft.attempts, traits),
  };
}

/** A creation sends only what was filled; without a category the API takes the athlete's. */
export function createBody(draft: ResultDraft, traits: DisciplineTraits): CreateBody {
  return Object.fromEntries(
    Object.entries(fields(draft, traits)).filter(([, value]) => value !== null),
  ) as CreateBody;
}

/** The stored row in the same shape, to compare with what the form would send. */
function storedFields(row: CompetitionResult): ReturnType<typeof fields> {
  const draft = draftOf(row, row.resultDate);
  return {
    disciplineId: row.discipline.id,
    phase: row.phase,
    resultDate: row.resultDate,
    status: row.status,
    mark: row.mark,
    position: row.position,
    heatNumber: row.heatNumber,
    lane: row.lane,
    bib: row.bib,
    wind: orNull(draft.wind),
    timing: row.timing,
    qualification: row.qualification,
    categoryId: row.category?.id ?? null,
    dqRule: row.dqRule,
    points: row.points,
    notes: row.notes,
    // Built like the form's, so the stored key order does not read as a change.
    attempts: attemptsOf(draft.attempts, {
      measurement: row.discipline.measurement,
      windMeasured: true,
    }),
  };
}

/** Only what differs from the stored row, or `null` when nothing does. */
export function updateBody(
  row: CompetitionResult,
  draft: ResultDraft,
  traits: DisciplineTraits,
): UpdateBody | null {
  const before: Record<string, unknown> = storedFields(row);
  const changed = Object.entries(fields(draft, traits)).filter(
    ([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key]),
  );
  return changed.length === 0 ? null : Object.fromEntries(changed);
}

/** Field name (or `attempt-<index>-<field>`) to the message under it. */
export type Problems = Record<string, string>;

const NUMBERS = [
  ['position', 1, 999],
  ['heatNumber', 1, 99],
  ['lane', 1, 20],
  ['points', 0, 99_999],
] as const;

const SEQUENCE = /^[OX–-]{1,3}$/;

/** What is checked before sending; the mark, the wind and the status are the API's to judge. */
export function draftProblems(draft: ResultDraft, traits: DisciplineTraits | null): Problems {
  const problems: Problems = {};
  if (!draft.participationId) problems.participationId = 'Escolha o atleta.';
  if (!draft.disciplineId) problems.disciplineId = 'Escolha a prova.';
  if (!draft.phase) problems.phase = 'Escolha a fase.';
  if (!draft.resultDate) problems.resultDate = 'Informe a data da prova.';
  for (const [name, min, max] of NUMBERS) {
    if (name === 'points' && traits?.measurement === 'points') continue;
    const value = draft[name].trim();
    if (value && !(/^\d+$/.test(value) && Number(value) >= min && Number(value) <= max)) {
      problems[name] = `Informe um número de ${min} a ${max}.`;
    }
  }
  if (!traits || !hasAttempts(traits.measurement)) return problems;
  draft.attempts.forEach((attempt, index) => {
    const at = (field: string) => `attempt-${index}-${field}`;
    if (traits.measurement === 'height') {
      if (!parseMark(attempt.height, 'height').ok) problems[at('height')] = 'Altura inválida.';
      if (!SEQUENCE.test(attempt.sequence.trim())) {
        problems[at('sequence')] = 'Use até 3 de O, X ou –.';
      }
      return;
    }
    if (attempt.outcome === 'mark' && !parseMark(attempt.mark, 'distance').ok) {
      problems[at('mark')] = 'Marca inválida.';
    }
    if (traits.windMeasured && attempt.wind.trim() && !parseWind(attempt.wind).ok) {
      problems[at('wind')] = 'Vento inválido.';
    }
  });
  return problems;
}
