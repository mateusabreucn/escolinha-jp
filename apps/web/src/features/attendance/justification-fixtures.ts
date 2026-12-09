import type {
  AthleteAttendanceMonth,
  AthleteAttendanceSession,
  AttendanceJustification,
} from '@escolinha/api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, vi } from 'vitest';
import { server } from '@/test/msw-server';
import { ATHLETE_ID } from '@/features/athletes/test-fixtures';

export { ATHLETE_ID };

/** Saturday, 05/12/2026, midday in Rio Verde. */
export const NOW = new Date('2026-12-05T15:00:00.000Z');

/** Freezes `Date` at `NOW`; timers stay real. */
export function useFixedToday() {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
}

export function attendanceSession(
  overrides: Partial<AthleteAttendanceSession> = {},
): AthleteAttendanceSession {
  return {
    sessionId: '0198c7a0-0000-7000-8000-00000000a001',
    assignmentId: '0198c7a0-0000-7000-8000-00000000b001',
    training: { id: '0198c7a0-0000-7000-8000-00000000d001', title: 'Velocidade e saída' },
    group: { id: '0198c7a0-0000-7000-8000-00000000e001', name: 'Sub-14 manhã' },
    event: null,
    startTime: '07:30',
    endTime: '09:00',
    status: 'present',
    effectiveStatus: 'present',
    note: null,
    justification: null,
    ...overrides,
  };
}

/** Three days: present (two sessions), absent with a pending justification, and excused. */
export function attendanceMonth(
  overrides: Partial<AthleteAttendanceMonth> = {},
): AthleteAttendanceMonth {
  return {
    athlete: { id: ATHLETE_ID, fullName: 'Maria Souza' },
    month: '2026-12',
    summary: {
      present: 1,
      absent: 1,
      excused: 1,
      expectedDays: 3,
      percentage: 50,
      belowThreshold: false,
    },
    days: [
      {
        date: '2026-12-01',
        status: 'present',
        sessions: [
          attendanceSession(),
          attendanceSession({
            sessionId: '0198c7a0-0000-7000-8000-00000000a002',
            training: { id: '0198c7a0-0000-7000-8000-00000000d002', title: 'Força em casa' },
            group: null,
            startTime: null,
            endTime: null,
            status: null,
            effectiveStatus: null,
          }),
        ],
      },
      {
        date: '2026-12-02',
        status: 'absent',
        sessions: [
          attendanceSession({
            sessionId: '0198c7a0-0000-7000-8000-00000000a003',
            status: 'absent',
            effectiveStatus: 'absent',
            justification: 'pending',
          }),
        ],
      },
      {
        date: '2026-12-03',
        status: 'excused',
        sessions: [
          attendanceSession({
            sessionId: '0198c7a0-0000-7000-8000-00000000a004',
            status: 'excused',
            effectiveStatus: 'excused',
            note: 'Afastado',
          }),
        ],
      },
    ],
    ...overrides,
  };
}

export const JUSTIFICATION_ID = '0198c7a0-0000-7000-8000-00000000f001';

export function justification(
  overrides: Partial<AttendanceJustification> = {},
): AttendanceJustification {
  return {
    id: JUSTIFICATION_ID,
    athlete: { id: ATHLETE_ID, fullName: 'Maria Souza' },
    fromDate: '2026-12-02',
    toDate: '2026-12-02',
    reason: 'Consulta médica de rotina.',
    status: 'pending',
    submittedAt: '2026-12-03T13:00:00.000Z',
    submittedBy: { userId: 'user-guardian', fullName: 'Joana Souza' },
    decidedAt: null,
    decidedBy: null,
    decisionNote: null,
    file: null,
    canDecide: false,
    canCancel: false,
    ...overrides,
  };
}

/** `GET /athletes/:id/attendance` answers from `answer` and records the months asked. */
export function mockAttendanceMonth(
  answer: (month: string, athleteId: string) => AthleteAttendanceMonth = (month) =>
    attendanceMonth({ month }),
) {
  const asked: { athleteId: string; month: string }[] = [];
  server.use(
    http.get('*/api/athletes/:id/attendance', ({ request, params }) => {
      const month = new URL(request.url).searchParams.get('month') ?? '';
      asked.push({ athleteId: String(params.id), month });
      return HttpResponse.json(answer(month, String(params.id)));
    }),
  );
  return { asked };
}

/** The athlete's justifications answer with the value `current()` returns at each request. */
export function mockJustifications(current: () => AttendanceJustification[] = () => []) {
  const calls = { count: 0 };
  server.use(
    http.get('*/api/athletes/:id/attendance/justifications', () => {
      calls.count += 1;
      return HttpResponse.json({ justifications: current() });
    }),
  );
  return calls;
}

/** The decider's queue answers with the value `current()` returns at each request. */
export function mockQueue(current: () => AttendanceJustification[]) {
  const calls = { count: 0 };
  server.use(
    http.get('*/api/attendance/justifications', () => {
      calls.count += 1;
      return HttpResponse.json({ justifications: current() });
    }),
  );
  return calls;
}

/** A gate for a slow answer: the handler awaits `held`, the test calls `release()`. */
export function holdAnswer() {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { held, release: () => release() };
}
