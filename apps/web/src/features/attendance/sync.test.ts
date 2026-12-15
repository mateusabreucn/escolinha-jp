import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REQUEST_TIMEOUT_MS } from '@/lib/request-timeout';
import { coachUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { readMarks } from './offline-db';
import { queueTaps, storeOpenedRollCall } from './offline-queue';
import { onMarksAnswered, syncQueue } from './sync';
import {
  ASSIGNMENT_ID,
  NEVER_ANSWERS,
  SESSION_ID,
  apiError,
  applyAll,
  record,
  session,
  type SentMark,
} from './test-fixtures';

const HEADER = {
  title: 'Velocidade e saída',
  targetName: 'Sub-14 manhã',
  date: '2026-12-02',
  startTime: null,
  endTime: null,
  locationName: null,
};

/** A roll call of `count` athletes stored on this phone, each with one queued tap. */
async function queueOneTapEach(count: number) {
  const records = Array.from({ length: count }, (_, index) =>
    record({
      athleteId: `0198c7a0-0000-7000-8000-${String(index).padStart(12, '0')}`,
      fullName: `Atleta ${index}`,
    }),
  );
  await storeOpenedRollCall(coachUser.id, session(records), HEADER, 0);
  await queueTaps(
    coachUser.id,
    SESSION_ID,
    records.map(({ athleteId, fullName }) => ({ athleteId, fullName, status: 'present' })),
  );
}

describe('syncQueue', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives up on a session check that never answers, so the queue is not stuck', async () => {
    await queueOneTapEach(1);
    let checks = 0;
    server.use(
      http.get('*/api/auth/me', () => {
        checks += 1;
        return NEVER_ANSWERS();
      }),
    );
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });

    const first = syncQueue(coachUser.id);
    await vi.waitFor(() => expect(checks).toBe(1));
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);

    expect(await first).toBe('offline');
    expect(await readMarks(coachUser.id)).toHaveLength(1);

    // The next round runs: nothing holds the queue.
    mockSession(coachUser);
    server.use(
      http.put('*/api/attendance/sessions/:id/records', async ({ request }) => {
        const body = (await request.json()) as { records: SentMark[] };
        return applyAll(body.records);
      }),
    );
    expect(await syncQueue(coachUser.id)).toBe('done');
    expect(await readMarks(coachUser.id)).toEqual([]);
  });

  it('sends more than 500 queued marks in batches of at most 500', async () => {
    mockSession(coachUser);
    const batches: SentMark[][] = [];
    server.use(
      http.put('*/api/attendance/sessions/:id/records', async ({ request }) => {
        const body = (await request.json()) as { records: SentMark[] };
        batches.push(body.records);
        return applyAll(body.records);
      }),
    );
    await queueOneTapEach(501);

    expect(await syncQueue(coachUser.id)).toBe('done');

    expect(batches.map((batch) => batch.length)).toEqual([500, 1]);
    expect(await readMarks(coachUser.id)).toEqual([]);
  });

  it('keeps the rest queued when the network drops between two batches', async () => {
    mockSession(coachUser);
    let calls = 0;
    server.use(
      http.put('*/api/attendance/sessions/:id/records', async ({ request }) => {
        calls += 1;
        if (calls > 1) return HttpResponse.error();
        const body = (await request.json()) as { records: SentMark[] };
        return applyAll(body.records);
      }),
    );
    await queueOneTapEach(501);

    expect(await syncQueue(coachUser.id)).toBe('offline');

    const left = await readMarks(coachUser.id);
    expect(left).toHaveLength(1);
    expect(left[0]?.state).toBe('pending');
  });

  it('sends nothing for a user who is not the one signed in', async () => {
    mockSession({ ...coachUser, id: 'user-other' });
    let calls = 0;
    server.use(
      http.put('*/api/attendance/sessions/:id/records', () => {
        calls += 1;
        return HttpResponse.json({ applied: [], stale: [], rejected: [] });
      }),
    );
    await queueOneTapEach(2);

    expect(await syncQueue(coachUser.id)).toBe('other_user');
    expect(calls).toBe(0);
    expect(await readMarks(coachUser.id)).toHaveLength(2);
  });

  it('tells the counts to read again when a whole batch is refused', async () => {
    mockSession(coachUser);
    server.use(
      http.put('*/api/attendance/sessions/:id/records', () =>
        apiError(409, 'attendance_month_closed', 'O mês 12/2026 está fechado para alterações.'),
      ),
    );
    await queueOneTapEach(1);
    const answered: unknown[] = [];
    const stop = onMarksAnswered((target) => answered.push(target));

    expect(await syncQueue(coachUser.id)).toBe('done');
    stop();

    expect((await readMarks(coachUser.id)).map((mark) => mark.state)).toEqual(['failed']);
    expect(answered).toEqual([{ kind: 'training', assignmentId: ASSIGNMENT_ID }]);
  });
});
