import type { AthleteAttendanceSession } from '@escolinha/api-client';
import { eventTypeLabels, type EventType } from '@escolinha/shared';
import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  guardianUser,
  managementUser,
  mockCatalogs,
  mockProfile,
} from '@/features/athletes/test-fixtures';
import { mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  attendanceMonth,
  attendanceSession,
  mockAttendanceMonth,
  mockJustifications,
  useFixedToday,
} from './justification-fixtures';
import { mockMonth, mockReport, mockReportGroups, report, reportRow } from './report-fixtures';

useFixedToday();

const AREA = `/minha-area/${ATHLETE_ID}?aba=frequencia`;
const EVENT_ID = '0198c7a0-0000-7000-8000-00000000c001';

function eventSession(
  overrides: Partial<AthleteAttendanceSession> = {},
  type: EventType = 'foundation_event',
  title = 'Festival de Atletismo',
): AthleteAttendanceSession {
  return attendanceSession({
    sessionId: '0198c7a0-0000-7000-8000-00000000a101',
    assignmentId: null,
    training: null,
    group: null,
    event: { id: EVENT_ID, title, type },
    startTime: null,
    endTime: null,
    ...overrides,
  });
}

const panel = () => screen.findByRole('tabpanel', { name: 'Frequência' });
const day = async (date: string) =>
  within(await panel()).findByRole('listitem', { name: new RegExp(date) });

describe('athlete month: event days (M7-D35)', () => {
  beforeEach(() => {
    mockSession(guardianUser);
    mockCatalogs();
    mockProfile();
    mockJustifications();
    server.use(
      http.get('*/api/athletes/:id/week', () =>
        HttpResponse.json({ week: '2026-W49', assignments: [] }),
      ),
    );
  });

  it.each(Object.entries(eventTypeLabels) as [EventType, string][])(
    'names a %s event by its title and "%s"',
    async (type, label) => {
      mockAttendanceMonth((month) =>
        attendanceMonth({
          month,
          days: [{ date: '2026-12-04', status: 'present', sessions: [eventSession({}, type)] }],
        }),
      );
      renderRoutes(AREA);

      const line = within(await day('04/12')).getByRole('listitem');
      expect(line).toHaveTextContent('Festival de Atletismo');
      expect(within(line).getByText(label)).toBeVisible();
    },
  );

  it('shows an event and a training of the same day as two lines, each with its own label', async () => {
    mockAttendanceMonth((month) =>
      attendanceMonth({
        month,
        days: [
          {
            date: '2026-12-04',
            status: 'present',
            sessions: [
              attendanceSession(),
              eventSession({ status: 'absent', effectiveStatus: 'absent' }),
            ],
          },
        ],
      }),
    );
    renderRoutes(AREA);

    const lines = within(await day('04/12')).getAllByRole('listitem');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toHaveTextContent('Velocidade e saída');
    expect(lines[0]).toHaveTextContent('Sub-14 manhã');
    expect(lines[0]).toHaveTextContent('07:30 às 09:00');
    expect(lines[0]).not.toHaveTextContent(eventTypeLabels.foundation_event);
    expect(lines[1]).toHaveTextContent('Festival de Atletismo');
    expect(lines[1]).toHaveTextContent('Falta');
    expect(lines[1]).not.toHaveTextContent('Sem horário');
  });

  it('keeps the justification marks on an event day', async () => {
    mockAttendanceMonth((month) =>
      attendanceMonth({
        month,
        days: [
          {
            date: '2026-12-04',
            status: 'absent',
            sessions: [
              eventSession({
                status: 'absent',
                effectiveStatus: 'absent',
                justification: 'pending',
              }),
            ],
          },
          {
            date: '2026-12-05',
            status: 'excused',
            sessions: [
              eventSession(
                {
                  sessionId: '0198c7a0-0000-7000-8000-00000000a102',
                  status: 'excused',
                  effectiveStatus: 'excused',
                  note: 'Afastado',
                },
                'meeting',
                'Reunião de pais',
              ),
            ],
          },
        ],
      }),
    );
    renderRoutes(AREA);

    expect(await day('04/12')).toHaveTextContent('Justificativa pendente');
    const second = await day('05/12');
    expect(second).toHaveTextContent('Reunião de pais');
    expect(second).toHaveTextContent('Afastado');
  });

  it('explains an event day nobody took the roll call of, like a training day', async () => {
    mockAttendanceMonth((month) =>
      attendanceMonth({
        month,
        days: [
          {
            date: '2026-12-04',
            status: null,
            sessions: [eventSession({ status: null, effectiveStatus: 'excused' })],
          },
        ],
      }),
    );
    renderRoutes(AREA);

    const line = await day('04/12');
    expect(line).toHaveTextContent('Não contou');
    expect(line).toHaveTextContent('Festival de Atletismo');
  });

  it('shows nothing for the days of an event that does not count: the API leaves them out', async () => {
    mockAttendanceMonth((month) =>
      attendanceMonth({
        month,
        summary: {
          present: 0,
          absent: 0,
          excused: 0,
          expectedDays: 0,
          percentage: null,
          belowThreshold: false,
        },
        days: [],
      }),
    );
    renderRoutes(AREA);

    const tab = await panel();
    expect(await within(tab).findByText('Nenhuma chamada neste mês.')).toBeVisible();
    expect(within(tab).queryByText('Festival de Atletismo')).not.toBeInTheDocument();
  });

  it('breaks a long event title instead of widening the page at 360 px', async () => {
    const title = 'Campeonato-Goiano-de-Atletismo-Sub-14-e-Sub-16-Etapa-Rio-Verde-2026';
    mockAttendanceMonth((month) =>
      attendanceMonth({
        month,
        days: [
          {
            date: '2026-12-04',
            status: 'present',
            sessions: [eventSession({}, 'external_competition', title)],
          },
        ],
      }),
    );
    renderRoutes(AREA);

    const line = within(await day('04/12')).getByRole('listitem');
    expect(within(line).getByText(title)).toHaveClass('wrap-anywhere', 'min-w-0');
    expect(within(line).getByText(eventTypeLabels.external_competition)).toHaveClass(
      'wrap-anywhere',
    );
  });
});

describe('/frequencia: athletes whose days include events', () => {
  beforeEach(() => {
    mockSession(managementUser);
    mockReportGroups();
    mockMonth();
  });

  it('shows the counts the API sends, with no row for an athlete who only had unchecked events', async () => {
    mockReport(() =>
      report({
        rows: [reportRow({ present: 2, absent: 0, excused: 0, expectedDays: 2, percentage: 100 })],
      }),
    );
    renderRoutes('/frequencia');

    const list = await screen.findByRole('table', { name: 'Frequência dos atletas' });
    const rows = within(list).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('Ana Lima');
    expect(rows[0]).toHaveTextContent('100%');
    expect(rows[0]).toHaveTextContent('Dias esperados:2');
  });
});
