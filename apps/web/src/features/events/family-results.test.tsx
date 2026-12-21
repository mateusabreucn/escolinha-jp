import type { CompetitionResult } from '@escolinha/api-client';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  EVENT_ID,
  PARTICIPATION_ID,
  familyView,
  ownAthlete,
} from '@/features/my-area/agenda-fixtures';
import {
  MARIA_ID,
  PEDRO_ID,
  derivedUser,
  maria,
  mockAthletes,
  pedro,
} from '@/features/my-area/test-fixtures';
import { useFixedWeek } from '@/features/trainings/assignment-fixtures';
import { errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { SPRINT, mockDisciplines, result } from './result-fixtures';
import { mockCategories, mockWrite } from './test-fixtures';
import { dayName, enabledRange } from '@/test/date-field';
import { pick } from '@/test/select';

useFixedWeek();

beforeEach(() => {
  mockAthletes([maria, pedro]);
  mockCategories();
  mockDisciplines();
});

const PATH = `/eventos/${EVENT_ID}`;
const RECORD = 'Lançar meu resultado';
const STARTED = { startsAt: '2026-12-02T11:00:00.000Z', endsAt: '2026-12-04T15:00:00.000Z' };

const own = (overrides: Partial<CompetitionResult> = {}) =>
  result({
    participationId: PARTICIPATION_ID,
    athleteId: MARIA_ID,
    athleteName: 'Maria Souza',
    ...overrides,
  });

function mockPage(event: object = familyView(STARTED), rows: () => CompetitionResult[] = () => []) {
  mockSession(derivedUser([maria, pedro]));
  const asked: string[] = [];
  server.use(
    http.get('*/api/events/:id', () => HttpResponse.json(event)),
    http.get('*/api/events/:id/results', ({ request }) => {
      asked.push(request.url);
      return HttpResponse.json({ results: rows() });
    }),
  );
  return asked;
}

const athlete = (name = 'Maria Souza') => screen.findByRole('group', { name });

describe("the athlete's own results", () => {
  it('shows nothing of results before the event', async () => {
    const asked = mockPage(familyView());
    renderRoutes(PATH);
    await athlete();
    expect(screen.queryByRole('button', { name: RECORD })).toBeNull();
    expect(asked).toEqual([]);
  });

  it('records a result for the own participation, without choosing an athlete', async () => {
    let rows: CompetitionResult[] = [];
    mockPage(familyView(STARTED), () => rows);
    const listed: string[] = [];
    server.use(
      http.get('*/api/events/:id/participations', ({ request }) => {
        listed.push(request.url);
        return HttpResponse.json(errorBody('forbidden', 'x'), { status: 403 });
      }),
    );
    const bodies = mockWrite('post', '*/api/participations/:id/results', () => {
      rows = [own({ enteredAs: 'family' })];
      return HttpResponse.json(rows[0], { status: 201 });
    });
    const user = userEvent.setup();
    renderRoutes(PATH);

    await user.click(await within(await athlete()).findByRole('button', { name: RECORD }));
    const dialog = await screen.findByRole('dialog', { name: RECORD });
    await within(dialog).findByLabelText('Fase');
    expect(within(dialog).queryByLabelText('Atleta')).toBeNull();
    await pick(user, within(dialog).getByLabelText('Prova'), SPRINT.id);
    await pick(user, within(dialog).getByLabelText('Fase'), 'final');
    await user.type(within(dialog).getByLabelText('Marca'), '12,50');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodies).toEqual([
      expect.objectContaining({ disciplineId: SPRINT.id, phase: 'final', mark: '12,50' }),
    ]);
    expect(listed).toEqual([]);
    expect(
      await within(await athlete()).findByRole('listitem', { name: '100 m · Final' }),
    ).toBeVisible();
  });

  it('asks the day of the result within the days of the event, the first one by default', async () => {
    mockPage(familyView(STARTED), () => []);
    const bodies = mockWrite('post', '*/api/participations/:id/results', () =>
      HttpResponse.json(own({ enteredAs: 'family' }), { status: 201 }),
    );
    const user = userEvent.setup();
    renderRoutes(PATH);

    await user.click(await within(await athlete()).findByRole('button', { name: RECORD }));
    const dialog = await screen.findByRole('dialog', { name: RECORD });
    await within(dialog).findByLabelText('Fase');
    const date = within(dialog).getByLabelText('Data da prova');
    expect(date).toHaveValue('02/12/2026');
    expect(await enabledRange(user, date)).toEqual([dayName('2026-12-02'), dayName('2026-12-04')]);
    fireEvent.change(date, { target: { value: '2026-12-04' } });
    await pick(user, within(dialog).getByLabelText('Prova'), SPRINT.id);
    await pick(user, within(dialog).getByLabelText('Fase'), 'final');
    await user.type(within(dialog).getByLabelText('Marca'), '12,50');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodies).toEqual([expect.objectContaining({ resultDate: '2026-12-04' })]);
  });

  it('shows the day of each result on an event of several days', async () => {
    mockPage(familyView(STARTED), () => [own({ resultDate: '2026-12-03' })]);
    renderRoutes(PATH);
    const row = await within(await athlete()).findByRole('listitem', { name: '100 m · Final' });
    expect(within(row).getByText('Data da prova')).toBeVisible();
    expect(within(row).getByText('03/12/2026')).toBeVisible();
  });

  it('cannot edit or delete a result entered by staff', async () => {
    mockPage(familyView(STARTED), () => [
      own({ canEdit: false }),
      own({ phase: 'heat', enteredAs: 'family', canEdit: true }),
    ]);
    renderRoutes(PATH);
    const section = await athlete();
    const staffRow = await within(section).findByRole('listitem', { name: '100 m · Final' });
    expect(within(staffRow).queryByRole('button')).toBeNull();
    const familyRow = within(section).getByRole('listitem', { name: /100 m · Eliminatória/ });
    expect(within(familyRow).getByRole('button', { name: 'Editar' })).toBeVisible();
    expect(within(familyRow).getByRole('button', { name: 'Excluir' })).toBeVisible();
  });

  it("keeps each athlete's results apart", async () => {
    mockPage(
      familyView({
        ...STARTED,
        athletes: [
          ownAthlete(),
          ownAthlete({
            athleteId: PEDRO_ID,
            name: 'Pedro Souza Lima',
            participation: {
              id: 'f0000000-0000-4000-8000-000000000002',
              origin: 'convoked',
              rsvp: 'yes',
            },
          }),
        ],
      }),
      () => [own()],
    );
    renderRoutes(PATH);
    expect(
      await within(await athlete()).findByRole('listitem', { name: '100 m · Final' }),
    ).toBeVisible();
    const other = await athlete('Pedro Souza Lima');
    expect(await within(other).findByText('Nenhum resultado lançado ainda.')).toBeVisible();
    expect(within(other).getByRole('button', { name: RECORD })).toBeVisible();
  });

  it('takes no new result on a cancelled event', async () => {
    mockPage(familyView({ ...STARTED, cancelledAt: '2026-12-01T12:00:00.000Z' }), () => [
      own({ canEdit: false }),
    ]);
    renderRoutes(PATH);
    const section = await athlete();
    expect(await within(section).findByRole('listitem', { name: '100 m · Final' })).toBeVisible();
    expect(within(section).queryByRole('button', { name: RECORD })).toBeNull();
  });
});
