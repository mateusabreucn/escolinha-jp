import { describe, expect, it } from 'vitest';
import { commentBodySchema, trainingContentSchema, trainingItemSchema } from './content.js';

const item = { position: 1, exercise: 'Tiros de 100 m' };
const block = { kind: 'main', position: 1, items: [item] };
const accepts = (input: unknown) => trainingContentSchema.safeParse(input).success;

describe('trainingContentSchema', () => {
  it('accepts a prescribed training with blocks and items', () => {
    const parsed = trainingContentSchema.parse({
      mode: 'prescribed',
      blocks: [
        { kind: 'warmup', position: 1, items: [{ position: 1, exercise: ' Trote ' }] },
        {
          kind: 'main',
          position: 2,
          items: [
            {
              position: 1,
              exercise: 'Tiros',
              sets: 6,
              reps: '1',
              distance: '100 m',
              target: '14"',
              rest: '2 min',
              notes: 'Saída em pé',
              recordsResult: true,
              resultMeasurement: 'time',
            },
          ],
        },
      ],
    });
    expect(parsed.blocks[0]?.items[0]).toMatchObject({ exercise: 'Trote', recordsResult: false });
    expect(parsed.blocks[1]?.items[0]?.resultMeasurement).toBe('time');
  });

  it('accepts a pdf training with no blocks', () => {
    expect(trainingContentSchema.parse({ mode: 'pdf' })).toEqual({ mode: 'pdf', blocks: [] });
  });

  it.each(['warmup', 'drills', 'main', 'cooldown'])('accepts the block kind %s', (kind) => {
    expect(accepts({ mode: 'prescribed', blocks: [{ ...block, kind }] })).toBe(true);
  });

  it.each([
    ['unknown mode', { mode: 'video', blocks: [] }],
    ['unknown block kind', { mode: 'prescribed', blocks: [{ ...block, kind: 'stretching' }] }],
    [
      'empty exercise',
      { mode: 'prescribed', blocks: [{ ...block, items: [{ position: 1, exercise: '  ' }] }] },
    ],
    ['position zero', { mode: 'prescribed', blocks: [{ ...block, position: 0 }] }],
    ['fractional position', { mode: 'prescribed', blocks: [{ ...block, position: 1.5 }] }],
    [
      'missing item position',
      { mode: 'prescribed', blocks: [{ ...block, items: [{ exercise: 'x' }] }] },
    ],
    ['sets zero', { mode: 'prescribed', blocks: [{ ...block, items: [{ ...item, sets: 0 }] }] }],
    [
      'duplicate block positions',
      { mode: 'prescribed', blocks: [block, { ...block, kind: 'cooldown' }] },
    ],
    [
      'duplicate item positions in a block',
      { mode: 'prescribed', blocks: [{ ...block, items: [item, { ...item, exercise: 'Outro' }] }] },
    ],
  ])('rejects %s', (_name, input) => {
    expect(accepts(input)).toBe(false);
  });

  it('allows the same item position in different blocks', () => {
    const second = { kind: 'cooldown', position: 2, items: [item] };
    expect(accepts({ mode: 'prescribed', blocks: [block, second] })).toBe(true);
  });

  describe('resultMeasurement exactly when recordsResult', () => {
    const withItem = (extra: Record<string, unknown>) => ({
      mode: 'prescribed',
      blocks: [{ ...block, items: [{ ...item, ...extra }] }],
    });

    it.each(['time', 'distance', 'height'])(
      'accepts %s with recordsResult',
      (resultMeasurement) => {
        expect(accepts(withItem({ recordsResult: true, resultMeasurement }))).toBe(true);
      },
    );

    it.each([
      ['recordsResult without a measurement', { recordsResult: true }],
      ['recordsResult with a null measurement', { recordsResult: true, resultMeasurement: null }],
      ['a measurement without recordsResult', { resultMeasurement: 'time' }],
      [
        'a measurement with recordsResult false',
        { recordsResult: false, resultMeasurement: 'time' },
      ],
      ['points', { recordsResult: true, resultMeasurement: 'points' }],
      ['an unknown measurement', { recordsResult: true, resultMeasurement: 'speed' }],
    ])('rejects %s', (_name, extra) => {
      expect(accepts(withItem(extra))).toBe(false);
    });

    it('accepts a null measurement when nothing is recorded', () => {
      expect(accepts(withItem({ recordsResult: false, resultMeasurement: null }))).toBe(true);
    });
  });
});

describe('commentBodySchema', () => {
  it('trims the body', () => {
    expect(commentBodySchema.parse({ body: '  Bom treino!  ' })).toEqual({ body: 'Bom treino!' });
  });

  it('accepts 2000 characters and rejects 2001', () => {
    expect(commentBodySchema.safeParse({ body: 'a'.repeat(2000) }).success).toBe(true);
    expect(commentBodySchema.safeParse({ body: 'a'.repeat(2001) }).success).toBe(false);
  });

  it.each(['', '   ', '\n\t'])('rejects the blank body %j', (body) => {
    expect(commentBodySchema.safeParse({ body }).success).toBe(false);
  });

  it('rejects a missing or non-string body', () => {
    expect(commentBodySchema.safeParse({}).success).toBe(false);
    expect(commentBodySchema.safeParse({ body: 5 }).success).toBe(false);
  });
});

describe('trainingItemSchema: the record discipline (M7-D21)', () => {
  const DISCIPLINE = '0b7c6d2e-8f1a-4c3b-9d2e-1f0a9b8c7d6e';
  const timed = {
    position: 1,
    exercise: 'Tiros de 100 m',
    recordsResult: true,
    resultMeasurement: 'time',
  } as const;

  it('takes a discipline, or null, on an item that records a result', () => {
    expect(trainingItemSchema.parse({ ...timed, disciplineId: DISCIPLINE }).disciplineId).toBe(
      DISCIPLINE,
    );
    expect(trainingItemSchema.parse({ ...timed, disciplineId: null }).disciplineId).toBeNull();
    expect(trainingItemSchema.parse(timed).disciplineId).toBeUndefined();
  });

  it('refuses a discipline on an item that records nothing', () => {
    const result = trainingItemSchema.safeParse({
      position: 1,
      exercise: 'Educativo',
      disciplineId: DISCIPLINE,
    });
    expect(result.success).toBe(false);
  });

  it('refuses a discipline id that is not a uuid', () => {
    expect(trainingItemSchema.safeParse({ ...timed, disciplineId: 'x' }).success).toBe(false);
  });
});
