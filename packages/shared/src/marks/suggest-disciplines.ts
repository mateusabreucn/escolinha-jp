import type { DisciplineKind } from './labels.js';
import type { Measurement, ResultMeasurement } from './mark.js';

export interface SuggestionItem {
  exercise: string;
  distance?: string | null;
  /** `null` for an item that records no result. */
  resultMeasurement?: ResultMeasurement | null;
}

export interface SuggestionDiscipline {
  /** The seed key; `null` for a discipline management added. */
  code: string | null;
  name: string;
  measurement: Measurement;
  kind: DisciplineKind;
  /** Set only for flat runs. */
  distanceM: number | null;
  active: boolean;
}

export interface DisciplineSuggestion<T> {
  /** In the order of the disciplines given; empty leaves the field empty. */
  candidates: T[];
  /** The one exact candidate, to be confirmed by the coach; `null` when there is none or a choice. */
  preselected: T | null;
}

/** The words of a field event, and the seed codes of its disciplines (they survive a rename). */
const FIELD_EVENTS: readonly (readonly [word: string, code: RegExp])[] = [
  ['distancia', /^long_jump$/],
  ['triplo', /^triple_jump$/],
  ['altura', /^high_jump$/],
  ['vara', /^pole_vault$/],
  ['peso', /^shot_/],
  ['disco', /^discus_/],
  ['dardo', /^javelin_/],
  ['martelo', /^hammer_/],
];

const HURDLE_CODE = /^hurdles_(\d+)_/;

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

const hasWord = (text: string, word: string) => new RegExp(`\\b${word}s?\\b`).test(text);

// `6x`, `6 x`: repetitions, not a distance.
const REPETITIONS = /\d+\s*[x×]\s*/g;
// A number, with thousands dots or a decimal part, and the unit that may follow it.
const AMOUNT =
  /(?<![\d.,])(\d{1,3}(?:\.\d{3})+(?!\d)|\d+(?:[.,]\d+)?)(?:\s*(km|metros?|m)(?![a-z]))?/g;
const THOUSANDS = /^\d{1,3}(?:\.\d{3})+$/;

/** The distances a text names, in metres: it needs `m`, `metros`, `km` or a thousands dot. */
function distancesIn(text: string): number[] {
  const found = new Set<number>();
  for (const [, amount = '', unit] of text.replace(REPETITIONS, '').matchAll(AMOUNT)) {
    const grouped = THOUSANDS.test(amount);
    if (!unit && !grouped) continue;
    const number = Number(grouped ? amount.replaceAll('.', '') : amount.replace(',', '.'));
    found.add(Math.round(unit === 'km' ? number * 1000 : number));
  }
  return [...found];
}

/** The distance field first, where a bare number (`1000`, `4x100`) is metres; then the exercise. */
function itemDistances(distance: string, exercise: string): number[] {
  const bare = distance.replace(REPETITIONS, '').trim();
  if (/^\d+$/.test(bare)) return [Number(bare)];
  const named = distancesIn(distance);
  return named.length > 0 ? named : distancesIn(exercise);
}

function hurdleDistance(discipline: SuggestionDiscipline): number | undefined {
  const code = HURDLE_CODE.exec(discipline.code ?? '');
  if (code) return Number(code[1]);
  const name = plain(discipline.name);
  return hasWord(name, 'barreira') ? distancesIn(name)[0] : undefined;
}

/**
 * The disciplines a training item may be linked to, read from what the coach typed (M7-D21). Only
 * active individual disciplines that measure what the item records. Nothing is linked by this: the
 * coach always confirms.
 */
export function suggestDisciplines<T extends SuggestionDiscipline>(
  item: SuggestionItem,
  disciplines: readonly T[],
): DisciplineSuggestion<T> {
  const distance = plain(item.distance ?? '');
  const exercise = plain(item.exercise);
  const text = `${distance} ${exercise}`;
  const linkable = disciplines.filter(
    (discipline) =>
      discipline.active &&
      discipline.kind === 'individual' &&
      discipline.measurement === item.resultMeasurement,
  );

  const distances = itemDistances(distance, exercise);
  // Hurdle races are timed; on a jump or a throw the word is just a drill.
  const hurdles = item.resultMeasurement === 'time' && hasWord(text, 'barreira');
  const fields = FIELD_EVENTS.filter(([word]) => hasWord(text, word));

  const candidates = linkable.filter((discipline) => {
    if (hurdles) {
      const metres = hurdleDistance(discipline);
      return metres !== undefined && distances.includes(metres);
    }
    if (discipline.distanceM !== null) return distances.includes(discipline.distanceM);
    const name = plain(discipline.name);
    return fields.some(([word, code]) =>
      discipline.code === null ? hasWord(name, word) : code.test(discipline.code),
    );
  });

  // Hurdle heights are never guessed, and two distances in one item are a choice.
  const exact = !hurdles && distances.length <= 1 && candidates.length === 1;
  return { candidates, preselected: exact ? (candidates[0] ?? null) : null };
}
