import { describe, expect, it } from 'vitest';
import { LoginFailureCounter } from './login-failures.js';

function counterAt(start: Date) {
  let now = start.getTime();
  const counter = new LoginFailureCounter({
    maxFailures: 5,
    windowMs: 15 * 60_000,
    now: () => now,
  });
  return { counter, advance: (ms: number) => (now += ms) };
}

const start = new Date('2026-11-23T12:00:00Z');

function failTimes(counter: LoginFailureCounter, times: number, email: string, ip: string) {
  for (let attempt = 0; attempt < times; attempt += 1) counter.recordFailure(email, ip);
}

describe('per (email, IP) login failure counter (M3-D9)', () => {
  it('blocks the pair after 5 failures', () => {
    const { counter } = counterAt(start);
    failTimes(counter, 4, 'a@x.com', '1.1.1.1');
    expect(counter.isBlocked('a@x.com', '1.1.1.1')).toBe(false);
    counter.recordFailure('a@x.com', '1.1.1.1');
    expect(counter.isBlocked('a@x.com', '1.1.1.1')).toBe(true);
  });

  it('does not block the same email from another IP, so the real user is not locked out', () => {
    const { counter } = counterAt(start);
    failTimes(counter, 5, 'a@x.com', '6.6.6.6');
    expect(counter.isBlocked('a@x.com', '6.6.6.6')).toBe(true);
    expect(counter.isBlocked('a@x.com', '1.1.1.1')).toBe(false);
  });

  it('does not block another email from the same IP', () => {
    const { counter } = counterAt(start);
    failTimes(counter, 5, 'a@x.com', '1.1.1.1');
    expect(counter.isBlocked('b@x.com', '1.1.1.1')).toBe(false);
  });

  it('forgets failures older than 15 minutes', () => {
    const { counter, advance } = counterAt(start);
    failTimes(counter, 5, 'a@x.com', '1.1.1.1');
    advance(15 * 60_000 - 1);
    expect(counter.isBlocked('a@x.com', '1.1.1.1')).toBe(true);
    advance(1);
    expect(counter.isBlocked('a@x.com', '1.1.1.1')).toBe(false);
  });

  it('counts failures in a sliding window', () => {
    const { counter, advance } = counterAt(start);
    failTimes(counter, 4, 'a@x.com', '1.1.1.1');
    advance(10 * 60_000);
    counter.recordFailure('a@x.com', '1.1.1.1');
    expect(counter.isBlocked('a@x.com', '1.1.1.1')).toBe(true);
    advance(5 * 60_000);
    // The first four fell out of the window; only the latest failure remains.
    expect(counter.isBlocked('a@x.com', '1.1.1.1')).toBe(false);
  });

  it('clears the pair on a successful login', () => {
    const { counter } = counterAt(start);
    failTimes(counter, 5, 'a@x.com', '1.1.1.1');
    counter.clear('a@x.com', '1.1.1.1');
    expect(counter.isBlocked('a@x.com', '1.1.1.1')).toBe(false);
  });

  it('drops expired pairs so memory stays bounded', () => {
    const { counter, advance } = counterAt(start);
    for (let index = 0; index < 100; index += 1)
      counter.recordFailure(`u${index}@x.com`, '1.1.1.1');
    expect(counter.size).toBe(100);
    advance(15 * 60_000);
    counter.recordFailure('late@x.com', '1.1.1.1');
    expect(counter.size).toBe(1);
  });
});
