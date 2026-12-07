import type {
  AttendanceMonth,
  AttendanceMonthChange,
  AttendanceMonthReopening,
  AttendanceReport,
  AttendanceReportRow,
  Group,
} from '@escolinha/api-client';
import { monthLastOpenDay } from '@escolinha/shared';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw-server';

export const BRUNO_ID = '0198c7a0-0000-7000-8000-000000000011';
export const ANA_ID = '0198c7a0-0000-7000-8000-000000000012';
export const CAIO_ID = '0198c7a0-0000-7000-8000-000000000013';
export const SUB14_ID = '0198c7a0-0000-7000-8000-00000000e001';
export const JUMPS_ID = '0198c7a0-0000-7000-8000-00000000e002';

export function reportRow(overrides: Partial<AttendanceReportRow> = {}): AttendanceReportRow {
  return {
    athlete: { id: ANA_ID, fullName: 'Ana Lima' },
    groups: [{ id: SUB14_ID, name: 'Sub-14 manhã' }],
    present: 8,
    absent: 1,
    excused: 1,
    expectedDays: 10,
    percentage: 89,
    belowThreshold: false,
    incompleteSessions: 0,
    pendingJustifications: 0,
    ...overrides,
  };
}

/** As the API sorts them: below the threshold first, then by name. */
export const REPORT_ROWS: AttendanceReportRow[] = [
  reportRow({
    athlete: { id: BRUNO_ID, fullName: 'Bruno Alves' },
    present: 1,
    absent: 3,
    excused: 2,
    expectedDays: 6,
    percentage: 25,
    belowThreshold: true,
    incompleteSessions: 2,
    pendingJustifications: 1,
  }),
  reportRow({
    groups: [
      { id: JUMPS_ID, name: 'Saltos' },
      { id: SUB14_ID, name: 'Sub-14 manhã' },
    ],
  }),
  reportRow({
    athlete: { id: CAIO_ID, fullName: 'Caio Dias' },
    groups: [],
    present: 0,
    absent: 0,
    excused: 0,
    expectedDays: 0,
    percentage: null,
    incompleteSessions: 1,
    pendingJustifications: 3,
  }),
];

export function report(overrides: Partial<AttendanceReport> = {}): AttendanceReport {
  return { month: '2026-12', threshold: 60, minDays: 3, rows: REPORT_ROWS, ...overrides };
}

/** `GET /attendance/report` answers from `answer` and records the queries asked. */
export function mockReport(
  answer: (query: URLSearchParams) => AttendanceReport = (query) =>
    report({ month: query.get('month') ?? '' }),
) {
  const asked: Record<string, string>[] = [];
  server.use(
    http.get('*/api/attendance/report', ({ request }) => {
      const query = new URL(request.url).searchParams;
      asked.push(Object.fromEntries(query));
      return HttpResponse.json(answer(query));
    }),
  );
  return { asked };
}

export function attendanceMonthView(overrides: Partial<AttendanceMonth> = {}): AttendanceMonth {
  const month = overrides.month ?? '2026-12';
  return {
    month,
    status: 'open',
    closeDate: monthLastOpenDay(month),
    reopenings: [],
    decidedAfterClose: [],
    ...overrides,
  };
}

const management = { userId: 'user-management', fullName: 'Mara Gestora' };

export function reopening(
  overrides: Partial<AttendanceMonthReopening> = {},
): AttendanceMonthReopening {
  return {
    id: '0198c7a0-0000-7000-8000-00000000c001',
    reason: 'Faltou lançar a chamada do dia 28.',
    reopenedAt: '2026-12-08T13:00:00.000Z',
    reopenedBy: management,
    closesAt: '2026-12-15T13:00:00.000Z',
    closedAt: null,
    closedBy: null,
    active: true,
    changes: [],
    ...overrides,
  };
}

export const CHANGES: AttendanceMonthChange[] = [
  {
    kind: 'attendance',
    action: 'attendance.update',
    at: '2026-12-08T14:00:00.000Z',
    author: { userId: 'user-coach', fullName: 'Caio Treinador' },
    athlete: { id: ANA_ID, fullName: 'Ana Lima' },
    date: '2026-11-28',
    before: 'absent',
    after: 'present',
  },
  {
    kind: 'attendance',
    action: 'attendance.athlete_remove',
    at: '2026-12-08T14:05:00.000Z',
    author: null,
    athlete: { id: BRUNO_ID, fullName: 'Bruno Alves' },
    date: '2026-11-28',
    before: null,
    after: null,
  },
  {
    kind: 'justification',
    action: 'attendance_justification.submit',
    at: '2026-12-08T15:00:00.000Z',
    author: management,
    athlete: { id: CAIO_ID, fullName: 'Caio Dias' },
    fromDate: '2026-11-10',
    toDate: '2026-11-12',
    before: null,
    after: 'accepted',
  },
];

/** `GET /attendance/months/:month` answers with `answer(month)` at each request. */
export function mockMonth(
  answer: (month: string) => AttendanceMonth = (month) => attendanceMonthView({ month }),
) {
  const asked: string[] = [];
  server.use(
    http.get('*/api/attendance/months/:month', ({ params }) => {
      asked.push(String(params.month));
      return HttpResponse.json(answer(String(params.month)));
    }),
  );
  return { asked };
}

function group(id: string, name: string, active = true): Group {
  return {
    id,
    name,
    color: null,
    createdAt: '2026-02-02T12:00:00.000Z',
    active,
    recommendedCategory: null,
    recommendedLevel: null,
    modalities: [],
    coaches: [],
    memberCount: 0,
  };
}

export function mockReportGroups() {
  server.use(
    http.get('*/api/groups', () =>
      HttpResponse.json([
        group(JUMPS_ID, 'Saltos'),
        group(SUB14_ID, 'Sub-14 manhã'),
        group('0198c7a0-0000-7000-8000-00000000e003', 'Fundo', false),
      ]),
    ),
  );
}
