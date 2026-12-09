import type {
  AttendanceMonth,
  AttendanceRecord,
  AttendanceSession,
  CurrentUser,
  EventAttendanceSession,
} from '@escolinha/api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, vi } from 'vitest';
import {
  ASSIGNMENT_ID,
  TODAY,
  detail,
  mockAssignment,
} from '@/features/trainings/assignment-fixtures';
import { EVENT_ID, coachView } from '@/features/events/test-fixtures';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';

export { ASSIGNMENT_ID, EVENT_ID, TODAY };
export const ROLL_CALL_PATH = `/chamada/${ASSIGNMENT_ID}`;
export const SESSION_ID = '0198c7a0-0000-7000-8000-00000000a001';

/** The server's clock in these tests: midday in Rio Verde on `TODAY`. */
export const SERVER_NOW = new Date(`${TODAY}T15:00:00.000Z`);
export const OPENED_AT = `${TODAY}T14:55:00.000Z`;

export const ANA = '0198c7a0-0000-7000-8000-000000000001';
export const BRUNO = '0198c7a0-0000-7000-8000-000000000002';
export const CARLA = '0198c7a0-0000-7000-8000-000000000003';
export const DAVI = '0198c7a0-0000-7000-8000-000000000004';
export const EVA = '0198c7a0-0000-7000-8000-000000000005';

export function record(overrides: Partial<AttendanceRecord> = {}): AttendanceRecord {
  return {
    athleteId: ANA,
    fullName: 'Ana Lima',
    status: null,
    effectiveStatus: null,
    note: null,
    markedAt: null,
    markedBy: null,
    added: false,
    personalized: false,
    justification: null,
    ...overrides,
  };
}

/** Ana unmarked; Bruno on leave (enters excused); Carla justified; Davi with a pending one. */
export const RECORDS: AttendanceRecord[] = [
  record(),
  record({
    athleteId: BRUNO,
    fullName: 'Bruno Souza',
    status: 'excused',
    effectiveStatus: 'excused',
    note: 'Afastado',
  }),
  record({
    athleteId: CARLA,
    fullName: 'Carla Dias',
    effectiveStatus: 'excused',
    justification: 'accepted',
  }),
  record({
    athleteId: DAVI,
    fullName: 'Davi Rocha',
    justification: 'pending',
    personalized: true,
  }),
];

export function session(records: AttendanceRecord[] = RECORDS): AttendanceSession {
  return {
    id: SESSION_ID,
    assignmentId: ASSIGNMENT_ID,
    date: TODAY,
    openedAt: OPENED_AT,
    openedBy: { userId: '0198c7a0-0000-7000-8000-00000000c001', fullName: 'Caio Treinador' },
    records,
  };
}

export const EVENT_SESSION_ID = '0198c7a0-0000-7000-8000-00000000a002';
/** The second of the three days of the event of these tests is `TODAY`. */
export const EVENT_PATH = `/chamada/evento/${EVENT_ID}/${TODAY}`;

/** 01/12 08:00 to 03/12 18:00 in Rio Verde, counting for attendance. */
export const attendanceEvent = coachView({
  startsAt: '2026-12-01T11:00:00.000Z',
  endsAt: '2026-12-03T21:00:00.000Z',
  countsForAttendance: true,
});

export function eventSession(records: AttendanceRecord[] = RECORDS): EventAttendanceSession {
  return {
    id: EVENT_SESSION_ID,
    eventId: EVENT_ID,
    date: TODAY,
    openedAt: OPENED_AT,
    openedBy: { userId: '0198c7a0-0000-7000-8000-00000000c001', fullName: 'Caio Treinador' },
    records,
  };
}

/** `GET /attendance/months/:month` of the roll call's month (M6-D11, D12); open by default. */
export function monthView(overrides: Partial<AttendanceMonth> = {}): AttendanceMonth {
  return {
    month: TODAY.slice(0, 7),
    status: 'open',
    closeDate: '2027-01-05',
    reopenings: [],
    decidedAfterClose: [],
    ...overrides,
  };
}

/** A month reopened until `closesAt`. */
export function reopenedMonth(closesAt: string): AttendanceMonth {
  return monthView({
    status: 'reopened',
    reopenings: [
      {
        id: '0198c7a0-0000-7000-8000-00000000d001',
        reason: 'Chamada esquecida',
        reopenedAt: SERVER_NOW.toISOString(),
        reopenedBy: { userId: '0198c7a0-0000-7000-8000-00000000c002', fullName: 'Gil Gestora' },
        closesAt,
        closedAt: null,
        closedBy: null,
        active: true,
        changes: [],
      },
    ],
  });
}

/** Answers the month of the roll call with what `view` returns now; counts the reads. */
export function mockMonth(view: () => AttendanceMonth | Response = () => monthView()) {
  const reads = { count: 0 };
  server.use(
    http.get('*/api/attendance/months/:month', () => {
      reads.count += 1;
      const answer = view();
      return answer instanceof Response ? answer : HttpResponse.json(answer);
    }),
  );
  return reads;
}

/** Headers of a real network answer: the server's `Date`, which the panel reads its clock from. */
export function serverHeaders(at: Date = SERVER_NOW) {
  return { Date: at.toUTCString() };
}

export interface SentMark {
  athleteId: string;
  status: AttendanceRecord['status'];
  markedAt: string;
}

export type MarksAnswer = (records: SentMark[]) => Response | Promise<Response>;

/** Every mark applied, as a resend of what is stored or a newer tap would be. */
export const applyAll: MarksAnswer = (records) =>
  HttpResponse.json({ applied: records, stale: [], rejected: [] }, { headers: serverHeaders() });

/**
 * The roll call screen online: the session, the scheduled training of its header, and
 * `PUT …/records` answered by `marks`. Returns every batch the panel sent.
 */
export function mockRollCall({
  user = coachUser,
  records = RECORDS,
  marks = applyAll,
  openStatus = 200,
}: {
  user?: CurrentUser;
  records?: AttendanceRecord[];
  marks?: MarksAnswer;
  openStatus?: 200 | 201;
} = {}) {
  mockSession(user);
  mockAssignment(detail());
  mockMonth();
  const batches: SentMark[][] = [];
  server.use(
    http.post('*/api/assignments/:id/attendance', () =>
      HttpResponse.json(session(records), { status: openStatus, headers: serverHeaders() }),
    ),
    http.put('*/api/attendance/sessions/:id/records', async ({ request }) => {
      const body = (await request.json()) as { records: SentMark[] };
      batches.push(body.records);
      return marks(body.records);
    }),
  );
  return { batches };
}

/** The roll call of an event day online, as `mockRollCall` is for a scheduled training. */
export function mockEventRollCall({
  user = coachUser,
  records = RECORDS,
  marks = applyAll,
}: { user?: CurrentUser; records?: AttendanceRecord[]; marks?: MarksAnswer } = {}) {
  mockSession(user);
  mockMonth();
  const batches: SentMark[][] = [];
  const sessionIds: string[] = [];
  server.use(
    http.get('*/api/events/:id', () => HttpResponse.json(attendanceEvent)),
    http.post('*/api/events/:id/attendance/:date', () =>
      HttpResponse.json(eventSession(records), { headers: serverHeaders() }),
    ),
    http.put('*/api/attendance/sessions/:id/records', async ({ request, params }) => {
      const body = (await request.json()) as { records: SentMark[] };
      batches.push(body.records);
      sessionIds.push(String(params.id));
      return marks(body.records);
    }),
  );
  return { batches, sessionIds };
}

/** A request the server never answers (weak signal): only a timeout ends it. */
export const NEVER_ANSWERS = () => new Promise<Response>(() => undefined);

/** No network at all: every request fails the way `fetch` does offline. */
export function goOffline() {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  server.use(http.all('*', () => HttpResponse.error()));
}

/** The signal is back: `navigator.onLine` and the `online` event (handlers are the test's). */
export function comeBackOnline() {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  window.dispatchEvent(new Event('online'));
}

export function apiError(status: number, code: string, message: string) {
  return HttpResponse.json(errorBody(code, message), { status, headers: serverHeaders() });
}

/** Freezes `Date` at `deviceNow` (the phone's clock); timers stay real. */
export function useDeviceClock(deviceNow: () => Date = () => SERVER_NOW) {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(deviceNow());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
}
