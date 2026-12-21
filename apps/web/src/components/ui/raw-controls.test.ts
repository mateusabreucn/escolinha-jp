import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '..', '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}

/** Every `<Tag … />` element of a file, from its opening to the first top-level `/>`. */
function elements(source: string, tag: string): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(new RegExp(`<${tag}\\b`, 'g'))) {
    let depth = 0;
    for (let i = match.index; i < source.length; i++) {
      const char = source[i];
      if (char === '{') depth++;
      else if (char === '}') depth--;
      else if (char === '/' && source[i + 1] === '>' && depth === 0) {
        found.push(source.slice(match.index, i + 2));
        break;
      }
    }
  }
  return found;
}

const files = sourceFiles(SRC).filter(
  (file) => !file.endsWith(join('components', 'ui', 'checkbox.tsx')),
);
const names = (list: string[]) => list.map((file) => relative(SRC, file));

describe('shared form controls', () => {
  it('renders no raw checkbox: every box is a Checkbox (the role="switch" toggles are not boxes)', () => {
    const offenders = files.filter((file) =>
      elements(readFileSync(file, 'utf8'), 'input').some(
        (element) => element.includes('type="checkbox"') && !element.includes('role="switch"'),
      ),
    );
    expect(names(offenders)).toEqual([]);
  });

  it('gives every search field an onClear', () => {
    const offenders = files.filter((file) =>
      elements(readFileSync(file, 'utf8'), 'Input').some(
        (element) => element.includes('type="search"') && !element.includes('onClear='),
      ),
    );
    expect(names(offenders)).toEqual([]);
  });

  it('keeps no raw search input', () => {
    const offenders = files.filter((file) =>
      elements(readFileSync(file, 'utf8'), 'input').some((element) =>
        element.includes('type="search"'),
      ),
    );
    expect(names(offenders)).toEqual([]);
  });

  it('renders no raw select: every dropdown is the Select component (a styled, accessible list)', () => {
    const offenders = files.filter(
      (file) =>
        !file.endsWith(join('components', 'ui', 'select.tsx')) &&
        /<select\b/.test(readFileSync(file, 'utf8')),
    );
    expect(names(offenders)).toEqual([]);
  });

  it('renders no browser date input: every date is a DateField (a typed field and a styled calendar)', () => {
    // Any element: `<input>`, `<Input>`, or a wrapper that forwards `type="date"` to one.
    const offenders = files.filter((file) =>
      /\btype=(?:"date"|\{'date'\})/.test(readFileSync(file, 'utf8')),
    );
    expect(names(offenders)).toEqual([]);
  });
});
