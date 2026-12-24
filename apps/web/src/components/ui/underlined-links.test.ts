import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = join(import.meta.dirname, '../..');

/** Links inside running text: the underline is what tells them from the words around them. */
const RUNNING_TEXT = [
  'components/markdown-view.tsx',
  'features/enrollment-form/consents-section.tsx',
];

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.(tsx?|css)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** Without the comments, which may talk about underlines. */
const code = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

/**
 * An underline that shows at rest: the `underline` class with no variant or with one that is not an
 * interaction (`md:underline`), an arbitrary `[text-decoration:…]`, the CSS property or `<u>`.
 */
function underlinedAtRest(text: string): string[] {
  const classes = code(text).match(/(?<![\w-])(?:[\w\-[\]()=&>*.]+:)*underline(?![\w-])/g) ?? [];
  const others =
    code(text).match(/text-decoration(?:-line)?\s*:\s*underline|textDecoration\w*|<u>/g) ?? [];
  return [
    ...classes.filter(
      (name) => !/(^|:)(group-|peer-)?(hover|focus|focus-visible|active):/.test(name),
    ),
    ...others,
  ];
}

const files = sources(src).map((path) => ({
  name: relative(src, path),
  underlines: underlinedAtRest(readFileSync(path, 'utf8')),
}));

describe('underlined links', () => {
  it.each([
    ['className="text-link underline"', true],
    ['className="md:underline"', true],
    ["'underline'", true],
    ['className="[text-decoration:underline]"', true],
    ["style={{ textDecoration: 'underline' }}", true],
    ['className="hover:underline"', false],
    ['className="md:hover:underline focus-visible:underline group-hover:underline"', false],
    ['className="no-underline underline-offset-4"', false],
    ['// replaces the underline of a link', false],
  ])('reads %s', (text, underlined) => {
    expect(underlinedAtRest(text).length > 0).toBe(underlined);
  });

  it('are only the ones in running text: any other link is a button or a coloured name', () => {
    const offenders = files.filter(({ underlines }) => underlines.length > 0);
    expect(offenders.map((file) => file.name).sort()).toEqual(RUNNING_TEXT);
  });
});
