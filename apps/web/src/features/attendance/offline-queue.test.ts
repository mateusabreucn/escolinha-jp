import type { CurrentUserWithContexts } from '@escolinha/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coachUser } from '@/test/api-mocks';
import {
  forgetSignedOutUser,
  readCachedUser,
  readMarks,
  readRollCall,
  writeCachedUser,
} from './offline-db';
import {
  applyBatchResult,
  failBatch,
  queueTaps,
  storeClockOffset,
  storeOpenedRollCall,
  storeRemovedAthlete,
} from './offline-queue';
import { ANA, ASSIGNMENT_ID, DAVI, SERVER_NOW, SESSION_ID, record, session } from './test-fixtures';

const USER = coachUser.id;
const HEADER = {
  title: 'Velocidade e saída',
  targetName: 'Sub-14 manhã',
  date: '2026-12-02',
  startTime: null,
  endTime: null,
  locationName: null,
};
const RECORDS = [record(), record({ athleteId: DAVI, fullName: 'Davi Rocha' })];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(SERVER_NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

async function openRollCall(offsetMs = 0) {
  await storeOpenedRollCall(USER, session(RECORDS), HEADER, offsetMs);
}

/** The `/auth/me` answer of the coach, with the acting contexts the panel gets. */
function signedIn(overrides: Partial<CurrentUserWithContexts> = {}): CurrentUserWithContexts {
  return {
    ...coachUser,
    derivedRoles: [],
    coachId: null,
    coachedAthleteCount: 3,
    actingFor: [],
    ...overrides,
  };
}

const tapAna = (status: 'present' | 'absent') =>
  queueTaps(USER, SESSION_ID, [{ athleteId: ANA, fullName: 'Ana Lima', status }]);

describe('older taps of an athlete', () => {
  it('leave the queue once the latest tap got an answer', async () => {
    await openRollCall();
    await tapAna('present');
    await tapAna('absent');
    const latest = (await readMarks(USER)).at(-1);
    if (!latest) throw new Error('no mark');

    await applyBatchResult(USER, SESSION_ID, [latest], {
      applied: [{ athleteId: ANA, status: 'absent', markedAt: latest.markedAt }],
      stale: [],
      rejected: [],
    });

    expect(await readMarks(USER)).toEqual([]);
  });

  it('leave the queue when the whole batch is refused, the latest stays failed', async () => {
    await openRollCall();
    await tapAna('present');
    await tapAna('absent');
    const latest = (await readMarks(USER)).at(-1);
    if (!latest) throw new Error('no mark');

    await failBatch(USER, [latest], 'O mês está fechado.');

    const left = await readMarks(USER);
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ status: 'absent', state: 'failed' });
  });
});

describe('the order of taps', () => {
  it('never goes back in time when the measured offset moves back a little', async () => {
    await openRollCall(0);
    await tapAna('present');
    await storeClockOffset(USER, SESSION_ID, -1_000);
    await tapAna('absent');

    const [first, second] = (await readMarks(USER)).map((mark) => Date.parse(mark.markedAt));
    expect(second).toBeGreaterThan(first ?? Infinity);
  });

  it('follows a large clock correction instead of the last tap', async () => {
    await openRollCall(0);
    await tapAna('present');
    await storeClockOffset(USER, SESSION_ID, -10 * 60_000);
    await tapAna('absent');

    const second = (await readMarks(USER)).at(-1);
    expect(Date.parse(second?.markedAt ?? '')).toBe(SERVER_NOW.getTime() - 10 * 60_000);
  });
});

describe('removing an athlete', () => {
  it("drops that athlete's queued marks and keeps the others", async () => {
    await openRollCall();
    await tapAna('present');
    await queueTaps(USER, SESSION_ID, [
      { athleteId: DAVI, fullName: 'Davi Rocha', status: 'absent' },
    ]);

    await storeRemovedAthlete(USER, SESSION_ID, DAVI);

    expect((await readMarks(USER)).map((mark) => mark.athleteId)).toEqual([ANA]);
  });
});

describe('signing out', () => {
  const OTHER_ASSIGNMENT = '0198c7a0-0000-7000-8000-00000000b002';
  const OTHER_SESSION = '0198c7a0-0000-7000-8000-00000000a002';

  it('keeps the roll calls that still have marks and forgets the others', async () => {
    await writeCachedUser(signedIn());
    await openRollCall();
    await storeOpenedRollCall(
      USER,
      { ...session(RECORDS), id: OTHER_SESSION, assignmentId: OTHER_ASSIGNMENT },
      HEADER,
      0,
    );
    await tapAna('present');

    await forgetSignedOutUser(USER);

    expect(
      await readRollCall(USER, { kind: 'training', assignmentId: ASSIGNMENT_ID }),
    ).toBeDefined();
    expect(
      await readRollCall(USER, { kind: 'training', assignmentId: OTHER_ASSIGNMENT }),
    ).toBeUndefined();
    expect(await readCachedUser()).toBeUndefined();
    expect(await readMarks(USER)).toHaveLength(1);
  });
});

describe('the cached user', () => {
  it('holds no e-mail and no acting contexts', async () => {
    await writeCachedUser(
      signedIn({ actingFor: [{ athleteId: ANA, fullName: 'Ana Lima', relation: 'self' }] }),
    );

    const cached = await readCachedUser();

    expect(cached?.id).toBe(USER);
    expect(cached).not.toHaveProperty('email');
    expect(cached).not.toHaveProperty('actingFor');
    expect(cached).not.toHaveProperty('coachedAthleteCount');
  });
});
