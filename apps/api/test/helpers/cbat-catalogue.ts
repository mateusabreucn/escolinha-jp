/**
 * Reads the seed data out of `2026-12-07-m7-cbat-catalogue.md`, so the tests compare the database
 * with the document itself and not with a second hand-typed copy of it.
 */
import { readFileSync } from 'node:fs';

const DOCUMENT = readFileSync(
  new URL('../../../../docs/superpowers/specs/2026-12-07-m7-cbat-catalogue.md', import.meta.url),
  'utf8',
);

/** The text from `start` up to the next `end` after it. */
function section(start: string, end: string): string {
  const from = DOCUMENT.indexOf(start);
  const to = DOCUMENT.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`catalogue section not found: ${start}`);
  return DOCUMENT.slice(from, to);
}

function rows(text: string): string[][] {
  return text
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
}

/** The rows whose first cell is a code, written between backticks. */
const codeRows = (text: string) =>
  rows(text)
    .filter((cells) => cells[0]!.startsWith('`'))
    .map((cells) => [cells[0]!.replaceAll('`', ''), ...cells.slice(1)]);

export interface ExpectedModality {
  code: string;
  name: string;
  parent: string | null;
}

export const expectedModalities = (): ExpectedModality[] => {
  const found = codeRows(section('### 3.1', '### 3.2'));
  return found.map(([code, name, parent]) => ({
    code: code!,
    name: name!,
    parent: parent === '—' ? null : (found.find((row) => row[1] === parent)?.[0] ?? null),
  }));
};

export interface ExpectedDiscipline {
  code: string;
  name: string;
  modality: string;
  kind: string;
  measurement: string;
  better: string;
  distanceM: number | null;
  windMeasured: boolean;
  official: boolean;
}

function discipline(
  code: string,
  name: string,
  modality: string,
  extra: Partial<ExpectedDiscipline> = {},
): ExpectedDiscipline {
  const measurement = extra.measurement ?? 'time';
  return {
    code,
    name,
    modality,
    kind: 'individual',
    measurement,
    better: measurement === 'time' ? 'lower' : 'higher',
    distanceM: null,
    windMeasured: false,
    official: true,
    ...extra,
  };
}

const wind = (cell: string) => cell.startsWith('yes');

export function expectedDisciplines(): ExpectedDiscipline[] {
  const flat = (text: string, official: boolean) =>
    codeRows(text).map(([code, name, modality, distance, windCell]) =>
      discipline(code!, name!, modality!, {
        distanceM: Number(distance),
        windMeasured: wind(windCell!),
        official,
      }),
    );
  const simple = (text: string, modality: string, extra: Partial<ExpectedDiscipline> = {}) =>
    codeRows(text).map(([code, name]) => discipline(code!, name!, modality, extra));

  return [
    ...flat(section('**Flat runs**', '**Hurdles**'), true),
    ...codeRows(section('**Hurdles**', '**Steeplechase**')).map(([code, name, windCell]) =>
      discipline(code!, name!, 'hurdles', { windMeasured: wind(windCell!) }),
    ),
    ...simple(section('**Steeplechase**', '**Race walk**'), 'steeplechase'),
    ...simple(section('**Race walk**', '**Relays**'), 'race_walk'),
    ...simple(section('**Relays**', '**Jumps**'), 'relays', { kind: 'relay' }),
    ...codeRows(section('**Jumps**', '**Throws**')).map(([code, name, measurement, windCell]) =>
      discipline(code!, name!, 'jumps', {
        measurement: measurement!,
        windMeasured: wind(windCell!),
      }),
    ),
    ...codeRows(section('**Throws**', '**Combined events**')).map(([code, name]) =>
      discipline(code!, name!, code!.startsWith('shot_') ? 'throws' : 'launches', {
        measurement: 'distance',
      }),
    ),
    ...simple(section('**Combined events**', '### 3.3'), 'combined', {
      kind: 'combined',
      measurement: 'points',
    }),
    ...flat(section('### 3.3', '### 3.4'), false),
  ];
}

const RELAYS = ['relay_4x100', 'relay_4x400', 'relay_4x100_mixed', 'relay_4x400_mixed'];
const JUMPS = ['long_jump', 'triple_jump', 'high_jump', 'pole_vault'];
const CATEGORY_CODES: Record<string, string> = {
  'Sub-14': 'u14',
  'Sub-16': 'u16',
  'Sub-18': 'u18',
  'Sub-20': 'u20',
  'Sub-23': 'u23',
  Adulto: 'adult',
};

/** `category sex discipline`, sorted: the §4 table with its shorthands written out. */
export function expectedProgramme(): string[] {
  const programme = new Map<string, string[]>();
  const expand = (cell: string, sex: 'male' | 'female', maleRuns: string[]): string[] => {
    const addition = /^as Sub-23 \+ (\w+)$/.exec(cell);
    if (addition) return [...programme.get(`u23 ${sex}`)!, addition[1]!];
    return cell.split(', ').flatMap((entry) => {
      if (entry === 'relays (4)') return RELAYS;
      if (entry === 'jumps (4)') return JUMPS;
      if (entry === 'same runs') return maleRuns;
      return [entry];
    });
  };
  for (const [category, male, female] of rows(section('## 4.', '"relays (4)" ='))) {
    const code = CATEGORY_CODES[category!];
    if (!code) continue;
    programme.set(`${code} male`, expand(male!, 'male', []));
    const maleRuns = programme.get(`${code} male`)!.filter((entry) => entry.startsWith('run_'));
    programme.set(`${code} female`, expand(female!, 'female', maleRuns));
  }
  return [...programme]
    .flatMap(([key, codes]) => codes.map((discipline) => `${key} ${discipline}`))
    .sort();
}

export const expectedAddedDocumentTypes = () =>
  codeRows(section('## 5.', 'The identity document')).map(
    ([code, name, requirement, minorsOnly, validity]) => ({
      code: code!,
      name: name!,
      requirement: requirement!,
      minorsOnly: minorsOnly === 'yes',
      validityMonths: validity === 'none' ? null : Number(validity),
    }),
  );
