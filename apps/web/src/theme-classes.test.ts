import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = import.meta.dirname;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$|fixtures/.test(name) ? [path] : [];
  });
}

const files = sourceFiles(SRC);

/** `file: class` of every class in the panel that matches. */
function uses(pattern: RegExp): string[] {
  return files.flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(pattern)].map(
      ([found]) => `${relative(SRC, file)}: ${found}`,
    ),
  );
}

/*
 * A class that is right in the light theme only. Colours that change with the theme are tokens
 * (`panel-colors.css`), so a screen never says which theme it is in.
 */
describe('theme classes', () => {
  it('reads blue text and icons from `link`: `primary` is a fill, too dark to read on a dark page', () => {
    expect(uses(/(?<![\w-])text-primary(?!-)\b/g)).toEqual([]);
  });

  it('draws the focus ring from `ring`', () => {
    expect(uses(/(?<![\w-])outline-primary\b/g)).toEqual([]);
  });

  it('mixes no strong colour with the page: a tint or a scrim has its own token', () => {
    expect(uses(/(?<![\w-])bg-(?!muted\/)[a-z-]+\/\d+/g)).toEqual([]);
  });

  it('writes no colour outside the tokens', () => {
    expect(uses(/#[0-9a-f]{6}\b|\b(?:rgba?|hsla?|oklch)\(/gi)).toEqual([]);
    expect(
      uses(
        /(?<![\w-])(?:bg|text|border|fill|stroke)-(?:white|black|(?:gray|slate|red|green|blue|yellow)-\d+)\b/g,
      ),
    ).toEqual([]);
  });

  it('has no `dark:` variant: a component carries no dark colours of its own', () => {
    expect(uses(/(?<![\w-])dark:[a-z-]+/g)).toEqual([]);
  });

  it.each(['dialog', 'popover', 'dropdown-menu', 'select', 'sonner'])(
    'puts the floating layer of ui/%s on the raised surface',
    (name) => {
      expect(readFileSync(join(SRC, 'components', 'ui', `${name}.tsx`), 'utf8')).toContain(
        'surface-raised',
      );
    },
  );
});
