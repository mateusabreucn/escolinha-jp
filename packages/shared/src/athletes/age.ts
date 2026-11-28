const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parses `YYYY-MM-DD`, rejecting other shapes and dates that do not exist (2012-02-30). */
function parseIsoDate(value: string): { year: number; month: number; day: number } {
  const match = ISO_DATE.exec(value);
  if (!match) throw new Error(`Invalid date, expected YYYY-MM-DD: ${value}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Invalid date: ${value}`);
  }
  return { year, month, day };
}

/** Age in a year by the CBAt rule: reference year minus birth year, whatever the birthday. */
export function ageInYear(birthDate: string, referenceYear: number): number {
  return referenceYear - parseIsoDate(birthDate).year;
}

/** The part of a category row the computed-category rule needs. `null` bounds are open. */
export interface CategoryRange {
  ageMin: number | null;
  ageMax: number | null;
  position: number;
  active: boolean;
}

/**
 * The active category whose range contains the athlete's age in `referenceYear`, or `null`.
 * Ranges should not overlap (the catalog checks it); if they do, the lowest position wins.
 */
export function categoryFor<T extends CategoryRange>(
  birthDate: string,
  categories: readonly T[],
  referenceYear: number,
): T | null {
  const age = ageInYear(birthDate, referenceYear);
  let best: T | null = null;
  for (const category of categories) {
    if (!category.active) continue;
    if (category.ageMin !== null && age < category.ageMin) continue;
    if (category.ageMax !== null && age > category.ageMax) continue;
    if (best === null || category.position < best.position) best = category;
  }
  return best;
}

const ADULT_AGE = 18;

/**
 * True when the person is under 18 on `date` (both `YYYY-MM-DD`). The 18th birthday already
 * counts as adult. Someone born on 29 February turns 18 on 1 March in a non-leap year.
 */
export function isMinorOn(birthDate: string, date: string): boolean {
  const birth = parseIsoDate(birthDate);
  parseIsoDate(date);
  const adultFrom = `${String(birth.year + ADULT_AGE).padStart(4, '0')}-${birthDate.slice(5)}`;
  return date < adultFrom;
}
