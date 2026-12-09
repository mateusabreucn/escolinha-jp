import {
  averageSpeedKmh,
  can,
  localDay,
  pickFastest,
  pickRecord,
  reviewedTrainingMark,
  type Actor,
  type BrazilianState,
  type MarkCandidate,
  type RecordDiscipline,
} from '@escolinha/shared';
import { HttpError, forbidden, notFound } from '../../http/errors.js';
import { visibleAthleteId } from './marks.repository.js';
import type {
  AthleteMarksView,
  AthleteRecordsView,
  MarkEntryView,
  MarksQuery,
  RecordMarkView,
} from './marks.schemas.js';
import type { MarksDeps } from './personal-marks.service.js';
import {
  chosenHighlights,
  competitionMarkRows,
  disciplinesByCode,
  lockHighlightDisciplines,
  lockHighlightOwner,
  personalMarkRows,
  replaceHighlights,
  trainingMarkRows,
} from './records.repository.js';

// Records, speed, history and chart of one athlete (M7-D23 to D29), computed on each read from
// the three sources; the ties and the review rules are `@escolinha/shared`'s. Readers:
// management, admin, coaches of the athlete, the athlete and linked guardians; anyone else gets
// 404 (M7-D28). Nothing here reads two athletes at once (M7-D27).

/** Highlighted while the athlete chose none (M7-D26), by seed code, in this order. */
const DEFAULT_HIGHLIGHT_CODES = ['run_100', 'run_400', 'run_1000', 'run_3000', 'run_5000'];

const athleteNotFound = () => notFound('athlete_not_found', 'Atleta não encontrado.');

type Origin = MarksQuery['origin'];

interface DisciplineColumns {
  disciplineId: string;
  disciplineName: string;
  measurement: MarkEntryView['discipline']['measurement'];
  better: RecordDiscipline['better'];
  kind: RecordDiscipline['kind'];
  distanceM: number | null;
}

/** One mark as listed, with what the record rules need of its discipline. */
interface CollectedMark extends MarkCandidate {
  rules: RecordDiscipline;
  distanceM: number | null;
  entry: MarkEntryView;
}

function collected(columns: DisciplineColumns, entry: MarkEntryView): CollectedMark {
  return {
    value: entry.value,
    date: entry.date,
    origin: entry.origin,
    rules: { better: columns.better, kind: columns.kind },
    distanceM: columns.distanceM,
    entry,
  };
}

const disciplineOf = (row: DisciplineColumns) => ({
  id: row.disciplineId,
  name: row.disciplineName,
  measurement: row.measurement,
});

const wind = (stored: string | null) => (stored === null ? null : Number(stored));

/**
 * Every mark of the athlete under the origin filter, in the order that settles the last tie:
 * competition results, manual marks, training repetitions.
 */
async function collectMarks(
  deps: MarksDeps,
  actor: Actor,
  athleteId: string,
  filter: { origin: Origin; disciplineId?: string },
): Promise<CollectedMark[]> {
  const canReview = can(actor, 'trainingMarks.review', { athleteId });
  const [results, manual, training] = await Promise.all([
    competitionMarkRows(deps.db, athleteId, filter.disciplineId),
    personalMarkRows(deps.db, athleteId, filter.disciplineId),
    trainingMarkRows(deps.db, athleteId, filter.disciplineId),
  ]);

  const fromResults = results.map((row) =>
    collected(row, {
      source: 'competition_result',
      discipline: disciplineOf(row),
      value: Number(row.markValue),
      mark: row.markText ?? '',
      date: row.resultDate ?? localDay(row.startsAt),
      origin: 'competition',
      title: row.eventTitle,
      timing: row.timing,
      wind: wind(row.windMps),
      enteredAs: row.enteredAs,
      corrected: false,
      countsForRecords: row.kind !== 'relay',
      resultId: row.resultId,
      eventId: row.eventId,
      phase: row.phase,
    }),
  );

  const fromPersonal = manual.map((row) =>
    collected(row, {
      source: 'personal_mark',
      discipline: disciplineOf(row),
      value: Number(row.markValue),
      mark: row.markText,
      date: row.date,
      origin: row.context,
      title: row.competitionName,
      timing: row.timing,
      wind: wind(row.windMps),
      enteredAs: row.enteredAs,
      corrected: false,
      countsForRecords: row.kind !== 'relay',
      personalMarkId: row.id,
      level: row.level,
      city: row.city,
      // Written only through the body schema's list of states.
      state: row.state as BrazilianState | null,
      position: row.position,
      notes: row.notes,
      canEdit: can(actor, 'personalMarks.update', { athleteId, enteredAs: row.enteredAs }),
    }),
  );

  const fromTraining = training.map((row) => {
    const typedValue = Number(row.resultValue);
    const typedMark = row.resultText ?? '';
    const reviewed = reviewedTrainingMark(
      typedValue,
      row.reviewAction === null
        ? null
        : {
            action: row.reviewAction,
            originalValue: Number(row.originalValue),
            correctedValue: row.correctedValue === null ? null : Number(row.correctedValue),
          },
    );
    const corrected = reviewed.state === 'corrected';
    return collected(row, {
      source: 'training',
      discipline: disciplineOf(row),
      value: reviewed.value ?? typedValue,
      mark: corrected ? (row.correctedText ?? typedMark) : typedMark,
      date: row.date,
      origin: 'training',
      title: row.trainingTitle,
      // Training marks are hand-timed (M7-D20).
      timing: 'manual',
      wind: null,
      enteredAs: null,
      corrected,
      countsForRecords: row.kind !== 'relay' && reviewed.state !== 'excluded',
      feedbackId: row.feedbackId,
      itemId: row.itemId,
      setNumber: row.setNumber,
      typedMark,
      typedValue,
      reviewState: reviewed.state === 'lapsed' && !canReview ? 'counted' : reviewed.state,
      reason: canReview ? row.reason : null,
      canReview,
    });
  });

  const all = [...fromResults, ...fromPersonal, ...fromTraining];
  return filter.origin === 'competition'
    ? all.filter((mark) => mark.origin === 'competition')
    : all;
}

/** The athlete's id when the actor may read its marks; 404 otherwise. */
async function readableAthlete(deps: MarksDeps, actor: Actor, id: string): Promise<string> {
  const athleteId = await visibleAthleteId(deps.db, id);
  if (!athleteId || !can(actor, 'athleteMarks.read', { athleteId })) throw athleteNotFound();
  return athleteId;
}

const recordMark = ({ entry }: CollectedMark): RecordMarkView => ({
  value: entry.value,
  mark: entry.mark,
  date: entry.date,
  source: entry.source,
  origin: entry.origin,
  title: entry.title,
  timing: entry.timing,
  wind: entry.wind,
  enteredAs: entry.enteredAs,
  corrected: entry.corrected,
});

function groupBy<K>(marks: CollectedMark[], key: (mark: CollectedMark) => K) {
  const groups = new Map<K, CollectedMark[]>();
  for (const mark of marks) {
    const group = groups.get(key(mark));
    if (group) group.push(mark);
    else groups.set(key(mark), [mark]);
  }
  return groups;
}

const recordOf = (marks: CollectedMark[]) => (marks[0] ? pickRecord(marks[0].rules, marks) : null);

/** Flat runs by distance, then everything else by name. */
const byDistanceThenName = (a: CollectedMark, b: CollectedMark) =>
  (a.distanceM ?? Number.MAX_SAFE_INTEGER) - (b.distanceM ?? Number.MAX_SAFE_INTEGER) ||
  a.entry.discipline.name.localeCompare(b.entry.discipline.name, 'pt-BR');

function speedOf(marks: CollectedMark[]): AthleteRecordsView['speed'] {
  const fastest = pickFastest(marks);
  const kmh = fastest && averageSpeedKmh(fastest.distanceM, fastest.value);
  if (!fastest || !kmh) return null;
  return { ...recordMark(fastest), discipline: fastest.entry.discipline, kmh };
}

/**
 * The chosen highlights, or the default ones when none was chosen. Only active disciplines: a
 * deactivated one cannot be sent back by the picker, and its record stays in the full list.
 */
async function highlightDisciplines(deps: MarksDeps, athleteId: string) {
  let rows = await chosenHighlights(deps.db, athleteId);
  if (rows.length === 0) {
    const defaults = await disciplinesByCode(deps.db, DEFAULT_HIGHLIGHT_CODES);
    rows = DEFAULT_HIGHLIGHT_CODES.flatMap((code) => defaults.filter((row) => row.code === code));
  }
  return rows
    .filter((row) => row.active)
    .map(({ id, name, measurement }) => ({ id, name, measurement }));
}

/** `GET /athletes/:id/records` (M7-D23, D25, D26). */
export async function athleteRecords(
  deps: MarksDeps,
  actor: Actor,
  id: string,
  origin: Origin,
): Promise<AthleteRecordsView> {
  const athleteId = await readableAthlete(deps, actor, id);
  const counted = (await collectMarks(deps, actor, athleteId, { origin })).filter(
    (mark) => mark.entry.countsForRecords,
  );
  const records = [...groupBy(counted, (mark) => mark.entry.discipline.id).values()]
    .flatMap((marks) => recordOf(marks) ?? [])
    .sort(byDistanceThenName);
  const byDiscipline = new Map(records.map((mark) => [mark.entry.discipline.id, mark]));
  const highlights = (await highlightDisciplines(deps, athleteId)).map((discipline) => {
    const record = byDiscipline.get(discipline.id);
    return { discipline, record: record ? recordMark(record) : null };
  });
  return {
    speed: speedOf(counted),
    highlights,
    records: records.map((mark) => ({
      discipline: mark.entry.discipline,
      record: recordMark(mark),
    })),
  };
}

/** The same day one year before, as text (29 February sorts right after 28). */
const yearBefore = (day: string) => `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`;

/**
 * One point per day, the best of it, over the window: the last 12 months up to `to` or today
 * (M7-D29). The record is the one of every date, so an older record flags no point.
 */
function chartSeries(
  marks: CollectedMark[],
  window: { from?: string; to?: string },
  today: string,
): AthleteMarksView['series'] {
  const counted = marks.filter((mark) => mark.entry.countsForRecords);
  const record = recordOf(counted);
  const end = window.to ?? today;
  const start = window.from ?? yearBefore(end);
  const shown = counted.filter((mark) => mark.date >= start && mark.date <= end);
  return [...groupBy(shown, (mark) => mark.date).values()]
    .flatMap((day) => recordOf(day) ?? [])
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((mark) => ({
      date: mark.date,
      value: mark.value,
      mark: mark.entry.mark,
      origin: mark.origin,
      source: mark.entry.source,
      corrected: mark.entry.corrected,
      record: mark === record,
    }));
}

/** `GET /athletes/:id/marks` (M7-D22, D29): the history, newest first, and the chart series. */
export async function athleteMarks(
  deps: MarksDeps,
  actor: Actor,
  id: string,
  query: MarksQuery,
): Promise<AthleteMarksView> {
  const athleteId = await readableAthlete(deps, actor, id);
  const { disciplineId, origin, from, to } = query;
  const marks = await collectMarks(deps, actor, athleteId, { origin, disciplineId });
  const listed = marks
    .filter((mark) => (!from || mark.date >= from) && (!to || mark.date <= to))
    // Stable: marks of one day keep the order of the sources.
    .sort((a, b) => b.date.localeCompare(a.date));
  return {
    marks: listed.map((mark) => mark.entry),
    series: disciplineId ? chartSeries(marks, { from, to }, localDay(deps.now())) : [],
    canAddMark: can(actor, 'personalMarks.create', { athleteId }),
  };
}

/**
 * `PUT /athletes/:id/record-highlights` (M7-D26): replaces the list. 404 for an athlete the actor
 * may not see, 403 for a coach; 400 `discipline_not_found`, 409 `discipline_inactive`. Not
 * audited (M7-D38).
 */
export async function setRecordHighlights(
  deps: MarksDeps,
  actor: Actor,
  id: string,
  disciplineIds: string[],
): Promise<{ disciplineIds: string[] }> {
  return deps.db.transaction(async (tx) => {
    const athleteId = await visibleAthleteId(tx, id);
    if (!athleteId) throw athleteNotFound();
    if (!can(actor, 'athleteMarks.setHighlights', { athleteId })) {
      throw can(actor, 'athleteMarks.read', { athleteId }) ? forbidden() : athleteNotFound();
    }
    await lockHighlightOwner(tx, athleteId);
    const found = await lockHighlightDisciplines(tx, disciplineIds);
    if (found.length !== disciplineIds.length) {
      throw new HttpError(400, 'discipline_not_found', 'Prova não encontrada.');
    }
    if (found.some((discipline) => !discipline.active)) {
      throw new HttpError(409, 'discipline_inactive', 'Esta prova está desativada.');
    }
    await replaceHighlights(tx, athleteId, disciplineIds);
    return { disciplineIds };
  });
}
