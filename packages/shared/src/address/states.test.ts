import { describe, expect, it } from 'vitest';
import { BRAZILIAN_STATES, brazilianStateSchema } from './states.js';

describe('BRAZILIAN_STATES', () => {
  it('lists the 27 federative units, upper case', () => {
    expect(BRAZILIAN_STATES).toHaveLength(27);
    expect(new Set(BRAZILIAN_STATES).size).toBe(27);
    expect(BRAZILIAN_STATES).toContain('GO');
    expect(BRAZILIAN_STATES).toContain('DF');
    for (const state of BRAZILIAN_STATES) expect(state).toMatch(/^[A-Z]{2}$/);
  });
});

describe('brazilianStateSchema', () => {
  it.each(['GO', 'SP', 'DF', 'TO'])('accepts %s', (state) => {
    expect(brazilianStateSchema.parse(state)).toBe(state);
  });

  it.each(['XX', 'go', 'Go', ' GO', 'GOI', '', 'BR'])('refuses %j', (state) => {
    const result = brazilianStateSchema.safeParse(state);
    expect(result.success).toBe(false);
    // The message the panel translates stays the same.
    expect(result.error?.issues[0]?.message).toBe('expected a two-letter state');
  });
});
