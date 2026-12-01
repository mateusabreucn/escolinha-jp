import { describe, expect, it } from 'vitest';
import { feedbackBodySchema } from './feedback.js';

const ITEM = '8d1d5c0e-4b8e-4f4e-9b0a-1f2f3a4b5c6d';
const OTHER = '9e2e6d1f-5c9f-4a5f-8c1b-2a3a4b5c6d7e';
const accepts = (input: unknown) => feedbackBodySchema.safeParse(input).success;

describe('feedbackBodySchema', () => {
  it('accepts the shortest answer', () => {
    expect(feedbackBodySchema.parse({ completed: true })).toEqual({ completed: true, results: [] });
    expect(accepts({ completed: false })).toBe(true);
  });

  it('accepts a full answer', () => {
    const parsed = feedbackBodySchema.parse({
      completed: true,
      rpe: 7,
      mood: 'good',
      hasPain: true,
      painLocation: ' joelho direito ',
      comment: ' Cansado no fim ',
      results: [
        { itemId: ITEM, setNumber: 1, text: '14"2' },
        { itemId: ITEM, setNumber: 2, text: '14,5' },
      ],
    });
    expect(parsed.painLocation).toBe('joelho direito');
    expect(parsed.comment).toBe('Cansado no fim');
    expect(parsed.results).toHaveLength(2);
  });

  it('requires completed', () => {
    expect(accepts({})).toBe(false);
    expect(accepts({ completed: 'yes' })).toBe(false);
  });

  it.each([1, 5, 10])('accepts rpe %i', (rpe) => {
    expect(accepts({ completed: true, rpe })).toBe(true);
  });

  it.each([0, 11, -1, 5.5, '7'])('rejects rpe %j', (rpe) => {
    expect(accepts({ completed: true, rpe })).toBe(false);
  });

  it.each(['exhausted', 'ok', 'good', 'great'])('accepts mood %s', (mood) => {
    expect(accepts({ completed: true, mood })).toBe(true);
  });

  it('rejects an unknown mood', () => {
    expect(accepts({ completed: true, mood: 'sad' })).toBe(false);
  });

  describe('pain', () => {
    it('accepts pain with a location and pain without one', () => {
      expect(accepts({ completed: true, hasPain: true, painLocation: 'tornozelo' })).toBe(true);
      expect(accepts({ completed: true, hasPain: true })).toBe(true);
    });

    it('accepts no pain without a location', () => {
      expect(accepts({ completed: true, hasPain: false })).toBe(true);
      expect(accepts({ completed: true, hasPain: false, painLocation: null })).toBe(true);
    });

    it.each([
      ['hasPain false', { hasPain: false, painLocation: 'joelho' }],
      ['hasPain missing', { painLocation: 'joelho' }],
      ['hasPain null', { hasPain: null, painLocation: 'joelho' }],
    ])('rejects a location with %s', (_name, extra) => {
      expect(accepts({ completed: true, ...extra })).toBe(false);
    });
  });

  describe('results', () => {
    it('rejects an empty text', () => {
      expect(
        accepts({ completed: true, results: [{ itemId: ITEM, setNumber: 1, text: '  ' }] }),
      ).toBe(false);
    });

    it.each([0, -1, 1.5])('rejects setNumber %j', (setNumber) => {
      expect(accepts({ completed: true, results: [{ itemId: ITEM, setNumber, text: '1' }] })).toBe(
        false,
      );
    });

    it('rejects an item id that is not a uuid', () => {
      expect(
        accepts({ completed: true, results: [{ itemId: 'x', setNumber: 1, text: '1' }] }),
      ).toBe(false);
    });

    it('rejects the same item and repetition twice, accepts it across items', () => {
      const dup = [
        { itemId: ITEM, setNumber: 1, text: '14"2' },
        { itemId: ITEM, setNumber: 1, text: '14"3' },
      ];
      expect(accepts({ completed: true, results: dup })).toBe(false);
      const ok = [
        { itemId: ITEM, setNumber: 1, text: '14"2' },
        { itemId: OTHER, setNumber: 1, text: '14"3' },
      ];
      expect(accepts({ completed: true, results: ok })).toBe(true);
    });
  });

  it('rejects a comment over 2000 characters', () => {
    expect(accepts({ completed: true, comment: 'a'.repeat(2001) })).toBe(false);
  });
});
