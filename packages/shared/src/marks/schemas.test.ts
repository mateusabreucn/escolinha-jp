import { describe, expect, it } from 'vitest';
import {
  competitionResultBodySchema,
  competitionResultUpdateSchema,
  personalMarkBodySchema,
  personalMarkProblem,
  personalMarkUpdateSchema,
  resultStatusProblem,
  trainingMarkReviewBodySchema,
} from './schemas.js';

const disciplineId = '3f0c2b9e-8a4d-4e7b-9b1a-0d6f5c2a1e10';
const result = { disciplineId, phase: 'final' };
const ok = (schema: { safeParse: (v: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe('competitionResultBodySchema (M7-D17)', () => {
  it('needs only the discipline and the phase, and defaults the status to ok', () => {
    expect(competitionResultBodySchema.parse(result)).toEqual({ ...result, status: 'ok' });
  });

  it('accepts a full CBAt row', () => {
    const full = {
      ...result,
      categoryId: disciplineId,
      status: 'ok',
      heatNumber: 99,
      lane: 20,
      bib: '1234567890',
      position: 999,
      mark: '13"10',
      timing: 'electronic',
      wind: '+1,8',
      qualification: 'by_place',
      points: 99_999,
      notes: 'x'.repeat(500),
    };
    expect(competitionResultBodySchema.parse(full)).toEqual(full);
  });

  it('accepts a result date as a calendar day, or null', () => {
    expect(
      competitionResultBodySchema.parse({ ...result, resultDate: '2026-12-10' }),
    ).toMatchObject({ resultDate: '2026-12-10' });
    expect(competitionResultBodySchema.parse({ ...result, resultDate: null })).toMatchObject({
      resultDate: null,
    });
    expect(competitionResultBodySchema.parse(result)).not.toHaveProperty('resultDate');
  });

  it.each(['10/12/2026', '2026-02-30', '2026-12-10T12:00:00Z', '', 20_261_210])(
    'rejects the result date %j',
    (resultDate) => {
      expect(ok(competitionResultBodySchema, { ...result, resultDate })).toBe(false);
    },
  );

  it.each([
    ['phase', 'finals'],
    ['status', 'foul'],
    ['heatNumber', 0],
    ['heatNumber', 100],
    ['lane', 21],
    ['bib', 'x'.repeat(11)],
    ['position', 0],
    ['position', 1000],
    ['position', 1.5],
    ['mark', ''],
    ['mark', 'x'.repeat(51)],
    ['timing', 'hand'],
    ['qualification', 'Q'],
    ['dqRule', 'x'.repeat(21)],
    ['points', -1],
    ['points', 100_000],
    ['notes', 'x'.repeat(501)],
    ['notes', 'a\u0000b'],
    ['categoryId', 'adult'],
  ])('refuses %s = %j', (field, value) => {
    expect(ok(competitionResultBodySchema, { ...result, [field]: value })).toBe(false);
  });

  it('accepts horizontal attempts: mark, foul or pass, wind per attempt', () => {
    const attempts = [
      { outcome: 'mark', mark: '5,20', wind: '+1,0' },
      { outcome: 'foul', wind: '-0,4' },
      { outcome: 'pass' },
    ];
    expect(competitionResultBodySchema.parse({ ...result, attempts }).attempts).toEqual(attempts);
  });

  it('accepts the heights and sequences of a vertical jump', () => {
    const attempts = [
      { height: '1,20', sequence: 'O' },
      { height: '1,25', sequence: '–' },
      { height: '1,30', sequence: 'XXO' },
      { height: '1,35', sequence: 'XXX' },
      { height: '1,40', sequence: '-' },
      { height: '1,45', sequence: 'XO' },
      { height: '1,50', sequence: 'X' },
    ];
    expect(ok(competitionResultBodySchema, { ...result, attempts })).toBe(true);
  });

  it.each([
    ['seven attempts', Array.from({ length: 7 }, () => ({ outcome: 'pass' }))],
    ['a mark attempt without a mark', [{ outcome: 'mark' }]],
    ['a foul with a mark', [{ outcome: 'foul', mark: '5,20' }]],
    ['an unreadable attempt mark', [{ outcome: 'mark', mark: 'cinco' }]],
    ['a bad attempt wind', [{ outcome: 'foul', wind: '+12' }]],
    ['an unreadable height', [{ height: 'alto', sequence: 'O' }]],
    ['four tries at a height', [{ height: '1,20', sequence: 'XXXO' }]],
    ['an unknown try', [{ height: '1,20', sequence: 'A' }]],
    ['mixed shapes', [{ outcome: 'pass' }, { height: '1,20', sequence: 'O' }]],
    ['31 heights', Array.from({ length: 31 }, () => ({ height: '1,20', sequence: 'O' }))],
  ])('refuses %s', (_label, attempts) => {
    expect(ok(competitionResultBodySchema, { ...result, attempts })).toBe(false);
  });

  it('updates any field alone, without re-defaulting the status', () => {
    expect(competitionResultUpdateSchema.parse({ position: 2 })).toEqual({ position: 2 });
    expect(competitionResultUpdateSchema.parse({ mark: null })).toEqual({ mark: null });
    expect(ok(competitionResultUpdateSchema, {})).toBe(false);
    expect(competitionResultUpdateSchema.parse({ resultDate: null })).toEqual({ resultDate: null });
    expect(competitionResultUpdateSchema.parse({ resultDate: '2026-12-10' })).toEqual({
      resultDate: '2026-12-10',
    });
    expect(ok(competitionResultUpdateSchema, { resultDate: '10/12/2026' })).toBe(false);
  });
});

describe('resultStatusProblem', () => {
  it.each([
    [{ status: 'ok', mark: '13"10' }, null],
    [{ status: 'ok', position: 1 }, null],
    [{ status: 'ok' }, 'result_status_conflict'],
    [{ status: 'ok', mark: null, position: null }, 'result_status_conflict'],
    [{ status: 'dns' }, null],
    [{ status: 'dnf', position: 8 }, null],
    [{ status: 'dnf', mark: '13"10' }, 'result_status_conflict'],
    [{ status: 'nm', mark: '5,20' }, 'result_status_conflict'],
    [{ status: 'dq', dqRule: 'RT 16.8' }, null],
    [{ status: 'ok', position: 1, dqRule: 'RT 16.8' }, 'result_status_conflict'],
  ] as const)('%j gives %s', (row, problem) => {
    expect(resultStatusProblem(row)).toBe(problem);
  });
});

const training = { disciplineId, date: '2026-03-01', context: 'training', mark: '13"1' };
const competition = {
  ...training,
  context: 'competition',
  competitionName: 'Jogos Escolares',
  level: 'school',
  city: 'Rio Verde',
  state: 'GO',
  position: 3,
};

describe('personalMarkBodySchema (M7-D19)', () => {
  it('accepts a training mark and a competition outside the system', () => {
    expect(personalMarkBodySchema.parse({ ...training, timing: 'manual', wind: '0' })).toEqual({
      ...training,
      timing: 'manual',
      wind: '0',
    });
    expect(personalMarkBodySchema.parse(competition)).toEqual(competition);
  });

  it.each([
    ['date', '01/03/2026'],
    ['context', 'event'],
    ['mark', ''],
    ['timing', 'auto'],
    ['level', 'world'],
    ['state', 'XX'],
    ['position', 0],
    ['competitionName', 'x'.repeat(121)],
    ['city', 'x'.repeat(81)],
    ['notes', 'x'.repeat(501)],
  ])('refuses %s = %j', (field, value) => {
    expect(ok(personalMarkBodySchema, { ...competition, [field]: value })).toBe(false);
  });

  it.each(['competitionName', 'level', 'city', 'state', 'position'] as const)(
    'refuses %s on a training mark',
    (field) => {
      expect(ok(personalMarkBodySchema, { ...training, [field]: competition[field] })).toBe(false);
    },
  );

  it('updates any field alone', () => {
    expect(personalMarkUpdateSchema.parse({ mark: '12"9' })).toEqual({ mark: '12"9' });
    expect(ok(personalMarkUpdateSchema, {})).toBe(false);
  });
});

describe('personalMarkProblem', () => {
  const today = '2026-12-07';

  it.each([
    [{ context: 'training', date: today }, null],
    [{ context: 'training', date: '2026-12-08' }, 'date_in_future'],
    [{ context: 'competition', date: today, competitionName: 'Jogos' }, null],
    [{ context: 'competition', date: today }, 'competition_name_required'],
    [{ context: 'competition', date: today, competitionName: null }, 'competition_name_required'],
  ] as const)('%j gives %s', (row, problem) => {
    expect(personalMarkProblem(row, today)).toBe(problem);
  });
});

describe('trainingMarkReviewBodySchema (M7-D22)', () => {
  const exclude = { action: 'exclude', reason: 'Largada antecipada', expectedValue: 13_100 };
  const correct = { ...exclude, action: 'correct', mark: '13"4' };

  it('accepts an exclusion and a correction', () => {
    expect(trainingMarkReviewBodySchema.parse(exclude)).toEqual(exclude);
    expect(trainingMarkReviewBodySchema.parse(correct)).toEqual(correct);
  });

  it.each([
    ['a correction without a mark', { ...exclude, action: 'correct' }],
    ['an exclusion with a mark', { ...exclude, mark: '13"4' }],
    ['no reason', { ...exclude, reason: '   ' }],
    ['a reason over 300', { ...exclude, reason: 'x'.repeat(301) }],
    ['no expected value', { action: 'exclude', reason: 'x' }],
    ['a zero expected value', { ...exclude, expectedValue: 0 }],
    ['an unknown action', { ...exclude, action: 'delete' }],
  ])('refuses %s', (_label, body) => {
    expect(ok(trainingMarkReviewBodySchema, body)).toBe(false);
  });
});
