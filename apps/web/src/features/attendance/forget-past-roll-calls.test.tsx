import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppShell } from '@/components/app-shell/app-shell';
import { adminUser, coachUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { forgetPastRollCalls, keepOnScreen } from './forget-past-roll-calls';
import { MARKS, ROLL_CALLS, readMarks, requestResult, transaction } from './offline-db';
import { failBatch, queueTaps, storeOpenedRollCall } from './offline-queue';
import { syncQueue } from './sync';
import { ANA, TODAY, applyAll, apiError, record, session, useDeviceClock } from './test-fixtures';

// The phone's clock is midday of 02/12/2026 in Rio Verde.
useDeviceClock();

const YESTERDAY = '2026-12-01';
const TOMORROW = '2026-12-03';
const OTHER_COACH = '0198c7a0-0000-7000-8000-00000000c0ff';

const sessionId = (n: number) => `0198c7a0-0000-7000-8000-0000000a010${n}`;
const assignmentId = (n: number) => `0198c7a0-0000-7000-8000-0000000b010${n}`;

/** A roll call this phone kept for `user`, written the way opening it online writes it. */
async function store(n: number, date: string, user: string = coachUser.id) {
  await storeOpenedRollCall(
    user,
    { ...session([record()]), id: sessionId(n), assignmentId: assignmentId(n), date },
    {
      title: 'Velocidade e saída',
      targetName: 'Sub-14 manhã',
      date,
      startTime: null,
      endTime: null,
      locationName: null,
    },
    0,
  );
}

const tap = (n: number, user: string = coachUser.id) =>
  queueTaps(user, sessionId(n), [{ athleteId: ANA, fullName: 'Ana Lima', status: 'present' }]);

async function keptSessions() {
  const kept = await transaction([ROLL_CALLS], 'readonly', async (tx) => {
    return (await requestResult(tx.objectStore(ROLL_CALLS).getAll())) as { sessionId: string }[];
  });
  return kept.map((rollCall) => rollCall.sessionId).sort();
}

describe('forgetPastRollCalls', () => {
  it('deletes the roll calls dated before today that have nothing to send', async () => {
    await store(1, YESTERDAY);
    await store(2, '2026-11-20');

    await forgetPastRollCalls();

    expect(await keptSessions()).toEqual([]);
  });

  it("keeps today's roll call, and any later one", async () => {
    await store(1, TODAY);
    await store(2, TOMORROW);

    await forgetPastRollCalls();

    expect(await keptSessions()).toEqual([sessionId(1), sessionId(2)]);
  });

  it('keeps a past roll call that has a queued mark', async () => {
    await store(1, YESTERDAY);
    await tap(1);

    await forgetPastRollCalls();

    expect(await keptSessions()).toEqual([sessionId(1)]);
    expect(await readMarks(coachUser.id)).toHaveLength(1);
  });

  it('keeps a past roll call that has a refused mark', async () => {
    await store(1, YESTERDAY);
    await tap(1);
    const [queued] = await readMarks(coachUser.id);
    if (!queued) throw new Error('no mark');
    await failBatch(coachUser.id, [queued], 'O mês 12/2026 está fechado para alterações.');

    await forgetPastRollCalls();

    expect(await keptSessions()).toEqual([sessionId(1)]);
    expect((await readMarks(coachUser.id))[0]?.state).toBe('failed');
  });

  it('judges each user on their own marks', async () => {
    await store(1, YESTERDAY);
    await store(2, YESTERDAY, OTHER_COACH);
    await store(3, YESTERDAY, OTHER_COACH);
    await tap(3, OTHER_COACH);

    await forgetPastRollCalls();

    // The first has nothing to send, the second is of a user whose marks are on another roll call.
    expect(await keptSessions()).toEqual([sessionId(3)]);
  });

  it('keeps the roll call that is open on screen until it is left', async () => {
    await store(1, YESTERDAY);
    const leave = keepOnScreen(coachUser.id, sessionId(1));

    await forgetPastRollCalls();
    expect(await keptSessions()).toEqual([sessionId(1)]);

    leave();
    await forgetPastRollCalls();
    expect(await keptSessions()).toEqual([]);
  });

  it('counts the day in Rio Verde, not in UTC', async () => {
    await store(1, TODAY);

    // 02:00 UTC of the 3rd is still the evening of the 2nd in Rio Verde.
    await forgetPastRollCalls(new Date(`${TOMORROW}T02:00:00.000Z`));

    expect(await keptSessions()).toEqual([sessionId(1)]);
  });
});

describe('after a sync', () => {
  const answer = () =>
    server.use(
      http.get('*/api/auth/me', () => HttpResponse.json(coachUser)),
      http.put('*/api/attendance/sessions/:id/records', async ({ request }) => {
        const body = (await request.json()) as { records: Parameters<typeof applyAll>[0] };
        return applyAll(body.records);
      }),
    );

  it('forgets the past roll call whose marks were all answered', async () => {
    answer();
    await store(1, YESTERDAY);
    await tap(1);

    expect(await syncQueue(coachUser.id)).toBe('done');

    expect(await readMarks(coachUser.id)).toEqual([]);
    expect(await keptSessions()).toEqual([]);
  });

  it('keeps the past roll call whose batch was refused, and one of today', async () => {
    mockSession(coachUser);
    server.use(
      http.put('*/api/attendance/sessions/:id/records', () =>
        apiError(409, 'attendance_month_closed', 'O mês 12/2026 está fechado para alterações.'),
      ),
    );
    await store(1, YESTERDAY);
    await store(2, TODAY);
    await tap(1);

    await syncQueue(coachUser.id);

    expect((await readMarks(coachUser.id))[0]?.state).toBe('failed');
    expect(await keptSessions()).toEqual([sessionId(1), sessionId(2)]);
  });

  it('keeps the past roll call still in use on screen', async () => {
    answer();
    await store(1, YESTERDAY);
    await tap(1);
    const leave = keepOnScreen(coachUser.id, sessionId(1));

    await syncQueue(coachUser.id);

    expect(await keptSessions()).toEqual([sessionId(1)]);
    leave();
  });

  it('forgets one with nothing to send even when the queue is empty', async () => {
    answer();
    await store(1, YESTERDAY);

    expect(await syncQueue(coachUser.id)).toBe('idle');

    expect(await keptSessions()).toEqual([]);
  });
});

describe('when the app starts', () => {
  it('forgets the past roll calls with nothing to send', async () => {
    mockSession(adminUser);
    await store(1, YESTERDAY);
    await store(2, TODAY);
    await store(3, YESTERDAY);
    await tap(3);

    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter initialEntries={['/']}>
          <AppShell>
            <p>conteúdo</p>
          </AppShell>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText('conteúdo')).toBeVisible();
    await waitFor(async () => expect(await keptSessions()).toEqual([sessionId(2), sessionId(3)]), {
      timeout: 3_000,
    });
    expect(
      await transaction([MARKS], 'readonly', (tx) => requestResult(tx.objectStore(MARKS).count())),
    ).toBe(1);
  });
});
