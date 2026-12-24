import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = join(import.meta.dirname, '../..');

function components(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return components(path);
    return entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx') ? [path] : [];
  });
}

const files = components(src).map((path) => ({
  name: relative(src, path),
  code: readFileSync(path, 'utf8'),
}));

/** The opening tags of plain HTML elements (`<span …>`), with their attributes. */
const htmlTags = (code: string) =>
  code.match(/<[a-z][a-z0-9]*\s(?:[^<>{}]|\{[^{}]*\}|=>)*>/g) ?? [];

describe('panel conventions', () => {
  it('uses the Tooltip, never the native title of an HTML element', () => {
    const offenders = files.filter(({ code }) =>
      htmlTags(code).some((tag) => /\stitle=/.test(tag)),
    );
    expect(offenders.map((file) => file.name)).toEqual([]);
  });

  it('leaves the padding and the width of a page to `Page`', () => {
    // Outside `AppShell`: the login screens and the public enrollment form.
    const outside = /^features\/(auth|enrollment-form)\//;
    const offenders = files.filter(({ name, code }) => !outside.test(name) && /mx-auto/.test(code));
    expect(offenders.map((file) => file.name)).toEqual([]);
  });
});
