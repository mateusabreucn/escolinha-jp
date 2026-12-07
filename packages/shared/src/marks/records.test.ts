import { describe, expect, it } from 'vitest';
import {
  averageSpeedKmh,
  formatSpeed,
  medalOf,
  pickFastest,
  pickRecord,
  type MarkCandidate,
} from './records.js';

const run100 = { kind: 'individual', better: 'lower' } as const;
const longJump = { kind: 'individual', better: 'higher' } as const;
const decathlon = { kind: 'combined', better: 'higher' } as const;
const relay = { kind: 'relay', better: 'lower' } as const;

const mark = (
  id: string,
  value: number,
  date: string,
  origin: MarkCandidate['origin'] = 'competition',
) => ({ id, value, date, origin });

describe('pickRecord (M7-D23)', () => {
  const marks = [
    mark('a', 13_200, '2026-03-01'),
    mark('b', 13_100, '2026-04-01'),
    mark('c', 13_900, '2026-05-01'),
  ];

  it('takes the lowest value when lower is better', () => {
    expect(pickRecord(run100, marks)?.id).toBe('b');
  });

  it('takes the highest value when higher is better', () => {
    expect(pickRecord(longJump, marks)?.id).toBe('c');
    expect(pickRecord(decathlon, marks)?.id).toBe('c');
  });

  it('returns null without candidates', () => {
    expect(pickRecord(run100, [])).toBeNull();
  });

  it('never makes a record of a relay mark', () => {
    expect(pickRecord(relay, marks)).toBeNull();
  });

  it('keeps the earliest date on a tie, whatever the order or origin', () => {
    const early = mark('early', 13_100, '2026-02-01', 'training');
    const late = mark('late', 13_100, '2026-06-01', 'competition');
    expect(pickRecord(run100, [late, early])?.id).toBe('early');
    expect(pickRecord(run100, [early, late])?.id).toBe('early');
    expect(pickRecord(longJump, [late, early])?.id).toBe('early');
  });

  it('prefers a competition over a training mark on the same value and date', () => {
    const training = mark('training', 13_100, '2026-02-01', 'training');
    const competition = mark('competition', 13_100, '2026-02-01', 'competition');
    expect(pickRecord(run100, [training, competition])?.id).toBe('competition');
    expect(pickRecord(run100, [competition, training])?.id).toBe('competition');
  });

  it('keeps the first of two marks that tie on everything', () => {
    const first = mark('first', 13_100, '2026-02-01');
    const second = mark('second', 13_100, '2026-02-01');
    expect(pickRecord(run100, [first, second])?.id).toBe('first');
  });

  it('prefers a better value over an earlier date or a competition', () => {
    const slow = mark('slow', 13_101, '2026-01-01', 'competition');
    const fast = mark('fast', 13_100, '2026-06-01', 'training');
    expect(pickRecord(run100, [slow, fast])?.id).toBe('fast');
  });
});

describe('averageSpeedKmh (M7-D25)', () => {
  it.each([
    [100, 10_000, 36],
    [100, 13_100, 27.48],
    [1000, 180_000, 20],
    [42_195, 7_200_000, 21.1],
  ])('is %i m in %i ms', (distanceM, timeMs, kmh) => {
    expect(averageSpeedKmh(distanceM, timeMs)).toBeCloseTo(kmh, 2);
  });

  it('has no speed without a flat distance or a time', () => {
    expect(averageSpeedKmh(null, 10_000)).toBeNull();
    expect(averageSpeedKmh(100, 0)).toBeNull();
    expect(averageSpeedKmh(0, 10_000)).toBeNull();
  });

  it.each([
    [36, '36,0 km/h'],
    [27.4809, '27,5 km/h'],
    [27.44999, '27,4 km/h'],
    // Exactly half a tenth goes up.
    [(549 * 3600) / 72_000, '27,5 km/h'],
    [19.96, '20,0 km/h'],
  ])('prints %d with one decimal', (kmh, text) => {
    expect(formatSpeed(kmh)).toBe(text);
  });
});

describe('pickFastest (M7-D25)', () => {
  const timed = (id: string, distanceM: number | null, value: number, date = '2026-03-01') => ({
    ...mark(id, value, date),
    distanceM,
  });

  it('takes the best average speed across distances', () => {
    const marks = [timed('400', 400, 60_000), timed('100', 100, 13_100), timed('30', 30, 5_000)];
    expect(pickFastest(marks)?.id).toBe('100');
  });

  it('ignores marks of disciplines without a distance (hurdles, walks, relays)', () => {
    expect(pickFastest([timed('hurdles', null, 9_000), timed('100', 100, 13_100)])?.id).toBe('100');
    expect(pickFastest([timed('hurdles', null, 9_000)])).toBeNull();
    expect(pickFastest([])).toBeNull();
  });

  it('compares the exact speed, not the printed one', () => {
    const marks = [timed('slower', 100, 13_101, '2026-01-01'), timed('faster', 100, 13_100)];
    expect(pickFastest(marks)?.id).toBe('faster');
  });

  it('breaks a tie like a record: earliest date, then competition', () => {
    const later = timed('later', 200, 26_200, '2026-05-01');
    const earlier = timed('earlier', 100, 13_100, '2026-04-01');
    expect(pickFastest([later, earlier])?.id).toBe('earlier');
    const training = { ...earlier, id: 'training', origin: 'training' as const };
    expect(pickFastest([training, earlier])?.id).toBe('earlier');
  });
});

describe('medalOf (M7-D17)', () => {
  it.each([
    [1, 'ok', 'final', 'gold'],
    [2, 'ok', 'final_by_time', 'silver'],
    [3, 'ok', 'single', 'bronze'],
    [4, 'ok', 'final', null],
    [null, 'ok', 'final', null],
    [1, 'ok', 'heat', null],
    [1, 'ok', 'qualification', null],
    [1, 'ok', 'semifinal', null],
    [1, 'ok', 'semifinal_by_time', null],
    [1, 'dq', 'final', null],
    [1, 'dns', 'final', null],
    [1, 'dnf', 'final', null],
    [1, 'nm', 'final', null],
  ] as const)('position %s, %s, %s gives %s', (position, status, phase, medal) => {
    expect(medalOf({ position, status, phase })).toBe(medal);
  });
});
