import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GROUP_COLORS } from './group-colors.ts';

const css = readFileSync(fileURLToPath(new URL('./tokens.css', import.meta.url)), 'utf8');

function token(name: string): string {
  const value = new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(css)?.[1];
  if (!value) throw new Error(`--color-${name} is not a #RRGGBB value in tokens.css`);
  return value.toLowerCase();
}

describe('GROUP_COLORS', () => {
  it('offers only #RRGGBB values, the format the groups API stores', () => {
    for (const { value } of GROUP_COLORS) expect(value).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('takes every colour from a brand token, so a token change cannot leave a stale swatch', () => {
    for (const { token: name, value } of GROUP_COLORS) expect(value).toBe(token(name));
  });

  it('never offers the same colour twice', () => {
    expect(new Set(GROUP_COLORS.map(({ value }) => value)).size).toBe(GROUP_COLORS.length);
  });

  it('names each colour in Brazilian Portuguese, so a swatch is never identified by colour alone', () => {
    for (const { label } of GROUP_COLORS) expect(label).toMatch(/\S/);
    expect(new Set(GROUP_COLORS.map(({ label }) => label)).size).toBe(GROUP_COLORS.length);
  });

  it('offers no status colours, which are for status only', () => {
    const forbidden = [token('success'), token('danger')];
    for (const { value } of GROUP_COLORS) expect(forbidden).not.toContain(value);
  });
});
