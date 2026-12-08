import type {
  PatchApiPersonalMarksByIdData,
  PersonalMarkEntry,
  PostApiAthletesByIdPersonalMarksData,
} from '@escolinha/api-client';
import {
  formatWind,
  type CompetitionLevel,
  type MarkContext,
  type Measurement,
  type TimingMethod,
} from '@escolinha/shared';

type CreateBody = PostApiAthletesByIdPersonalMarksData['body'];
type UpdateBody = PatchApiPersonalMarksByIdData['body'];

/** The form: every field as text, `''` meaning none. */
export interface MarkDraft {
  disciplineId: string;
  context: MarkContext;
  date: string;
  mark: string;
  timing: TimingMethod | '';
  wind: string;
  competitionName: string;
  level: CompetitionLevel | '';
  city: string;
  state: string;
  position: string;
  notes: string;
}

/** Which fields the chosen discipline has. */
export interface DisciplineTraits {
  measurement: Measurement;
  windMeasured: boolean;
}

export function draftOf(row: PersonalMarkEntry | null): MarkDraft {
  return {
    disciplineId: row?.discipline.id ?? '',
    context: row?.origin ?? 'training',
    date: row?.date ?? '',
    mark: row?.mark ?? '',
    timing: row?.timing ?? '',
    // A stored wind as it is typed: `+1,8`.
    wind: row && row.wind !== null ? formatWind(row.wind).replace(' m/s', '') : '',
    competitionName: row?.title ?? '',
    level: row?.level ?? '',
    city: row?.city ?? '',
    state: row?.state ?? '',
    position: row?.position == null ? '' : String(row.position),
    notes: row?.notes ?? '',
  };
}

const orNull = (value: string) => value.trim() || null;

/** Every field as the API takes it; what the discipline or the context does not have is `null`. */
function fields(draft: MarkDraft, traits: DisciplineTraits) {
  const competition = draft.context === 'competition';
  return {
    disciplineId: draft.disciplineId,
    context: draft.context,
    date: draft.date,
    mark: draft.mark.trim(),
    timing: traits.measurement === 'time' ? draft.timing || null : null,
    wind: traits.windMeasured ? orNull(draft.wind) : null,
    competitionName: competition ? orNull(draft.competitionName) : null,
    level: competition ? draft.level || null : null,
    city: competition ? orNull(draft.city) : null,
    state: competition ? draft.state || null : null,
    position: competition && draft.position.trim() ? Number(draft.position) : null,
    notes: orNull(draft.notes),
  };
}

/** A creation sends only what was filled. */
export function createBody(draft: MarkDraft, traits: DisciplineTraits): CreateBody {
  return Object.fromEntries(
    Object.entries(fields(draft, traits)).filter(([, value]) => value !== null),
  ) as CreateBody;
}

/**
 * Only what differs from the stored mark, or `null` when nothing does. A change to a discipline
 * without wind always clears it: the API checks the merged row.
 */
export function updateBody(
  row: PersonalMarkEntry,
  draft: MarkDraft,
  traits: DisciplineTraits,
): UpdateBody | null {
  const stored: Record<string, unknown> = fields(draftOf(row), {
    measurement: row.discipline.measurement,
    windMeasured: true,
  });
  const next = fields(draft, traits);
  const moved = next.disciplineId !== row.discipline.id;
  const changed = Object.entries(next).filter(
    ([key, value]) => value !== stored[key] || (key === 'wind' && moved && !traits.windMeasured),
  );
  return changed.length === 0 ? null : Object.fromEntries(changed);
}

/** Field name to the message under it. */
export type Problems = Record<string, string>;

/** What is checked before sending; the mark's format, the wind and the date are the API's. */
export function draftProblems(draft: MarkDraft): Problems {
  const problems: Problems = {};
  if (!draft.disciplineId) problems.disciplineId = 'Escolha a prova.';
  if (!draft.date) problems.date = 'Informe a data.';
  if (!draft.mark.trim()) problems.mark = 'Informe a marca.';
  const position = draft.position.trim();
  if (draft.context === 'competition' && position && !/^[1-9]\d{0,2}$/.test(position)) {
    problems.position = 'Informe um número de 1 a 999.';
  }
  return problems;
}
