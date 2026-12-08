import { describe, expect, it } from 'vitest';
import { reviewedTrainingMark } from './training-mark-review.js';

// M7-D22: a staff review applies only while the repetition still holds the value it was made on.

describe('reviewedTrainingMark (M7-D22)', () => {
  it('counts the repetition as typed when nobody reviewed it', () => {
    expect(reviewedTrainingMark(12_500, null)).toEqual({ state: 'counted', value: 12_500 });
  });

  it('leaves an excluded repetition out of the records', () => {
    const review = { action: 'exclude', originalValue: 12_500, correctedValue: null } as const;
    expect(reviewedTrainingMark(12_500, review)).toEqual({ state: 'excluded', value: null });
  });

  it('gives a corrected repetition the corrected value', () => {
    const review = { action: 'correct', originalValue: 12_500, correctedValue: 13_100 } as const;
    expect(reviewedTrainingMark(12_500, review)).toEqual({ state: 'corrected', value: 13_100 });
  });

  it('lets the review lapse once the family changed the value: the new value counts', () => {
    const exclude = { action: 'exclude', originalValue: 12_500, correctedValue: null } as const;
    const correct = { action: 'correct', originalValue: 12_500, correctedValue: 13_100 } as const;
    expect(reviewedTrainingMark(12_600, exclude)).toEqual({ state: 'lapsed', value: 12_600 });
    expect(reviewedTrainingMark(12_600, correct)).toEqual({ state: 'lapsed', value: 12_600 });
  });

  it('applies again when the family types the reviewed value back', () => {
    const review = { action: 'exclude', originalValue: 12_500, correctedValue: null } as const;
    expect(reviewedTrainingMark(12_500, review).state).toBe('excluded');
  });
});
