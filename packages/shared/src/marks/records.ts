import type { DisciplineKind, MarkContext, Medal, ResultPhase, ResultStatus } from './labels.js';

/** One mark that may be a record (M7-D23), already filtered by athlete, discipline and reviews. */
export interface MarkCandidate {
  /** The stored value: milliseconds, millimetres or points. */
  value: number;
  /** `YYYY-MM-DD`. */
  date: string;
  origin: MarkContext;
}

export interface RecordDiscipline {
  kind: DisciplineKind;
  better: 'lower' | 'higher';
}

/**
 * The first mark by `score` (higher wins); ties keep the earliest date, then a competition before a
 * training mark, then the order given.
 */
function best<T extends MarkCandidate>(
  candidates: readonly T[],
  score: (candidate: T) => number,
): T | null {
  let winner: T | null = null;
  for (const candidate of candidates) {
    if (!winner) {
      winner = candidate;
      continue;
    }
    const difference = score(candidate) - score(winner);
    const wins =
      difference > 0 ||
      (difference === 0 &&
        (candidate.date < winner.date ||
          (candidate.date === winner.date &&
            candidate.origin === 'competition' &&
            winner.origin === 'training')));
    if (wins) winner = candidate;
  }
  return winner;
}

/** The personal record of one discipline (M7-D23). Relay marks are team marks: never a record. */
export function pickRecord<T extends MarkCandidate>(
  discipline: RecordDiscipline,
  candidates: readonly T[],
): T | null {
  if (discipline.kind === 'relay') return null;
  const direction = discipline.better === 'higher' ? 1 : -1;
  return best(candidates, (candidate) => direction * candidate.value);
}

/**
 * The average speed in km/h (M7-D25), unrounded; `null` without a flat distance (hurdles,
 * steeplechase, walks and relays have none) or a time.
 */
export function averageSpeedKmh(distanceM: number | null, timeMs: number): number | null {
  if (distanceM === null || distanceM <= 0 || timeMs <= 0) return null;
  return (distanceM * 3600) / timeMs;
}

/** One decimal, halves up: `27,5 km/h`. */
export function formatSpeed(kmh: number): string {
  // The epsilon keeps an exact half (27,45) from falling short in floating point.
  const tenths = Math.round(kmh * 10 + 1e-9);
  return `${Math.floor(tenths / 10)},${tenths % 10} km/h`;
}

/**
 * "Velocidade mais rápida" (M7-D25): the time mark with the best average speed, ties as in
 * `pickRecord`. Marks without a distance never count.
 */
export function pickFastest<T extends MarkCandidate & { distanceM: number | null }>(
  candidates: readonly T[],
): T | null {
  const speed = (candidate: T) => averageSpeedKmh(candidate.distanceM, candidate.value);
  return best(
    candidates.filter((candidate) => speed(candidate) !== null),
    (candidate) => speed(candidate) ?? 0,
  );
}

const MEDAL_PHASES: ReadonlySet<ResultPhase> = new Set(['final', 'final_by_time', 'single']);

/** The medal of a result (M7-D17): top three of a deciding phase with status `ok`. */
export function medalOf(result: {
  position: number | null | undefined;
  status: ResultStatus;
  phase: ResultPhase;
}): Medal | null {
  const { position, status, phase } = result;
  if (status !== 'ok' || !MEDAL_PHASES.has(phase)) return null;
  if (position === 1) return 'gold';
  if (position === 2) return 'silver';
  return position === 3 ? 'bronze' : null;
}
