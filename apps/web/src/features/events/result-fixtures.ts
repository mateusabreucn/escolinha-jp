import type { CatalogDiscipline, CompetitionResult } from '@escolinha/api-client';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { coachUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { ANA, listRow, mockParticipantList, participationOf } from './participant-fixtures';
import {
  coachView,
  EVENT_ID,
  fullView,
  managementUser,
  mockCategories,
  mockEvent,
} from './test-fixtures';

/** Started before "today" (08/12/2026), so results are open: three days, 07 to 09/12/2026. */
export const started = {
  startsAt: '2026-12-07T11:00:00.000Z',
  endsAt: '2026-12-09T21:00:00.000Z',
};

/** The same event on one day only (07/12/2026). */
export const startedOneDay = {
  startsAt: '2026-12-07T11:00:00.000Z',
  endsAt: '2026-12-07T21:00:00.000Z',
};

function discipline(
  id: string,
  name: string,
  measurement: CatalogDiscipline['measurement'],
  windMeasured = false,
): CatalogDiscipline {
  return {
    id,
    name,
    measurement,
    windMeasured,
    active: true,
    better: measurement === 'time' ? 'lower' : 'higher',
    code: null,
    distanceM: null,
    kind: measurement === 'points' ? 'combined' : 'individual',
    modalityId: 'f0000000-0000-4000-8000-000000000001',
    official: true,
  };
}

export const SPRINT = discipline('d1000000-0000-4000-8000-000000000001', '100 m', 'time', true);
export const MIDDLE = discipline('d1000000-0000-4000-8000-000000000002', '800 m', 'time');
export const LONG_JUMP = discipline(
  'd1000000-0000-4000-8000-000000000003',
  'Salto em distância',
  'distance',
  true,
);
export const HIGH_JUMP = discipline(
  'd1000000-0000-4000-8000-000000000004',
  'Salto em altura',
  'height',
);
export const COMBINED = discipline('d1000000-0000-4000-8000-000000000005', 'Tetratlo', 'points');

export function mockDisciplines(
  disciplines: CatalogDiscipline[] = [SPRINT, MIDDLE, LONG_JUMP, HIGH_JUMP, COMBINED],
) {
  server.use(http.get('*/api/catalogs/disciplines', () => HttpResponse.json(disciplines)));
}

let sequence = 0;

export function result(overrides: Partial<CompetitionResult> = {}): CompetitionResult {
  sequence += 1;
  return {
    id: `90000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    participationId: participationOf(ANA),
    athleteId: ANA,
    athleteName: 'Ana Lima',
    discipline: { id: SPRINT.id, name: SPRINT.name, measurement: SPRINT.measurement },
    category: { id: 'c0000000-0000-4000-8000-000000000014', name: 'Sub-14' },
    phase: 'final',
    resultDate: '2026-12-07',
    heatNumber: null,
    lane: null,
    bib: null,
    position: null,
    status: 'ok',
    mark: '12,50',
    markValue: 12500,
    timing: null,
    wind: null,
    dqRule: null,
    qualification: null,
    points: null,
    attempts: null,
    notes: null,
    medal: null,
    enteredAs: 'staff',
    canEdit: true,
    ...overrides,
  };
}

export function mockResults(rows: () => CompetitionResult[]) {
  server.use(http.get('*/api/events/:id/results', () => HttpResponse.json({ results: rows() })));
}

/** Opens the "Resultados" tab as management, or as a coach when `coach` is set. */
export async function openResults(
  options: { coach?: boolean; event?: Parameters<typeof fullView>[0] } = {},
) {
  const overrides = { ...started, ...options.event };
  const event = options.coach ? { ...coachView(), ...overrides } : fullView(overrides);
  mockSession(options.coach ? coachUser : managementUser);
  mockCategories();
  mockEvent(event as Parameters<typeof mockEvent>[0]);
  const rendered = renderRoutes(`/eventos/${EVENT_ID}?aba=resultados`);
  await screen.findByRole('heading', { level: 1, name: event.title });
  return { ...rendered, user: userEvent.setup() };
}

/** Opens the form of a new result, with the catalog and the participants loaded. */
export async function openNewResult(
  participants = [listRow(ANA)],
  rows: CompetitionResult[] = [],
  event?: Parameters<typeof fullView>[0],
) {
  mockDisciplines();
  mockParticipantList(() => participants);
  mockResults(() => rows);
  const opened = await openResults({ coach: true, event });
  await opened.user.click(await screen.findByRole('button', { name: 'Lançar resultado' }));
  const dialog = await screen.findByRole('dialog', { name: 'Lançar resultado' });
  await within(dialog).findByLabelText('Fase');
  return { ...opened, dialog };
}

/** Opens the form of an existing result. */
export async function openEditResult(
  row: CompetitionResult,
  event?: Parameters<typeof fullView>[0],
) {
  mockDisciplines();
  mockParticipantList(() => [listRow(ANA)]);
  mockResults(() => [row]);
  const opened = await openResults({ coach: true, event });
  await opened.user.click(await screen.findByRole('button', { name: 'Editar' }));
  const dialog = await screen.findByRole('dialog', { name: 'Editar resultado de Ana Lima' });
  await within(dialog).findByLabelText('Fase');
  return { ...opened, dialog };
}
