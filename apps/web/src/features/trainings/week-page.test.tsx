import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { athleteOnlyUser, mockGroupList, retired, sub14 } from '@/features/groups/test-fixtures';
import { coachUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ASSIGNMENT_ID,
  OTHER_ASSIGNMENT_ID,
  WEEK,
  anaTarget,
  managementCoach,
  mockWeek,
  useFixedWeek,
  weekAssignment,
  weekPayload,
} from './assignment-fixtures';
import { errorBody, managementOnlyUser } from './test-fixtures';
import { inList, loaded, pick } from '@/test/select';

useFixedWeek();

const FILLED = weekPayload([
  weekAssignment(),
  weekAssignment({
    id: OTHER_ASSIGNMENT_ID,
    target: anaTarget,
    date: '2026-12-04',
    startTime: null,
    endTime: null,
    location: null,
    reachedCount: 1,
    answeredCount: 0,
  }),
]);

describe('Minha semana', () => {
  it('shows the assignments of each day with target, time, place and answers', async () => {
    mockSession(coachUser);
    const calls = mockWeek(() => FILLED);

    renderRoutes('/semana');

    expect(await screen.findByRole('heading', { level: 1, name: 'Minha semana' })).toBeVisible();
    expect(screen.getByText('30/11/2026 a 06/12/2026')).toBeInTheDocument();
    const wednesday = await screen.findByRole('region', { name: 'quarta-feira, 02/12' });
    const group = within(wednesday).getByRole('link', { name: /Velocidade e saída/ });
    expect(group).toHaveAttribute('href', `/atribuicoes/${ASSIGNMENT_ID}`);
    expect(group).toHaveTextContent('Velocidade e saída');
    expect(group).toHaveTextContent('Sub-14 manhã');
    expect(group).toHaveTextContent('19:00 às 20:30');
    expect(group).toHaveTextContent('Pista da Prefeitura');
    expect(group).toHaveTextContent('8/12 respostas');
    const friday = screen.getByRole('region', { name: 'sexta-feira, 04/12' });
    const athlete = within(friday).getByRole('link', { name: /Ana Lima/ });
    expect(athlete).toHaveTextContent('Ana Lima');
    expect(athlete).toHaveTextContent('Individual');
    expect(athlete).toHaveTextContent('Sem horário');
    expect(athlete).toHaveTextContent('Sem local');
    expect(athlete).toHaveTextContent('0/1 respostas');
    expect(screen.queryByRole('region', { name: /segunda-feira/ })).not.toBeInTheDocument();
    expect(calls[0]?.url.searchParams.get('week')).toBe(WEEK);
    expect(calls[0]?.url.searchParams.get('groupId')).toBeNull();
  });

  it('moves between Monday-to-Sunday weeks and comes back to this one', async () => {
    mockSession(coachUser);
    const calls = mockWeek((url) => weekPayload([], url.searchParams.get('week') ?? WEEK));
    const { router } = renderRoutes('/semana');
    const user = userEvent.setup();
    const lastWeek = () => calls.at(-1)?.url.searchParams.get('week');

    await user.click(await screen.findByRole('button', { name: 'Próxima semana' }));
    expect(await screen.findByText('07/12/2026 a 13/12/2026')).toBeInTheDocument();
    await waitFor(() => expect(lastWeek()).toBe('2026-W50'));
    expect(router.state.location.search).toBe('?week=2026-W50');

    await user.click(screen.getByRole('button', { name: 'Semana anterior' }));
    await user.click(screen.getByRole('button', { name: 'Semana anterior' }));
    expect(await screen.findByText('23/11/2026 a 29/11/2026')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Esta semana' }));
    expect(await screen.findByText('30/11/2026 a 06/12/2026')).toBeInTheDocument();
  });

  it('crosses the year in the navigator', async () => {
    mockSession(coachUser);
    mockWeek((url) => weekPayload([], url.searchParams.get('week') ?? WEEK));
    renderRoutes('/semana?week=2026-W53');
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Próxima semana' }));

    expect(await screen.findByText('04/01/2027 a 10/01/2027')).toBeInTheDocument();
  });

  it('falls back to the current week when the address names a week that does not exist', async () => {
    mockSession(coachUser);
    const calls = mockWeek();

    renderRoutes('/semana?week=2027-W53');

    expect(await screen.findByText('30/11/2026 a 06/12/2026')).toBeInTheDocument();
    await waitFor(() => expect(calls[0]?.url.searchParams.get('week')).toBe(WEEK));
  });

  it('says an empty week is empty and how to schedule, with no button in it', async () => {
    mockSession(coachUser);
    mockWeek();

    renderRoutes('/semana');

    expect(await screen.findByText('Nenhum treino nesta semana.')).toBeInTheDocument();
    expect(
      screen.getByText('Abra um treino em “Treinos” e use “Atribuir” para agendar.'),
    ).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Atribuir um treino' })).not.toBeInTheDocument();
  });

  it('shows loading, then an error with a retry', async () => {
    mockSession(coachUser);
    let fail = true;
    server.use(
      http.get('*/api/assignments/week', () =>
        fail
          ? HttpResponse.json(errorBody('internal', 'boom'), { status: 500 })
          : HttpResponse.json(weekPayload([])),
      ),
    );
    renderRoutes('/semana');
    const user = userEvent.setup();

    expect(await screen.findByText('Carregando…')).toBeInTheDocument();
    expect(await screen.findByText('Não foi possível carregar a semana.')).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await screen.findByText('Nenhum treino nesta semana.')).toBeInTheDocument();
  });

  it('shows no access on a 403', async () => {
    mockSession(coachUser);
    server.use(
      http.get('*/api/assignments/week', () =>
        HttpResponse.json(errorBody('forbidden', 'Forbidden'), { status: 403 }),
      ),
    );

    renderRoutes('/semana');

    expect(
      await screen.findByText('Você não tem permissão para ver esta página.'),
    ).toBeInTheDocument();
  });

  it('shows no access to an athlete without asking the API', async () => {
    mockSession(athleteOnlyUser);

    renderRoutes('/semana');

    expect(
      await screen.findByText('Você não tem permissão para ver esta página.'),
    ).toBeInTheDocument();
  });

  it('does not offer a coach the group filter', async () => {
    mockSession(coachUser);
    mockWeek(() => FILLED);

    renderRoutes('/semana');

    await screen.findByRole('region', { name: 'quarta-feira, 02/12' });
    expect(screen.queryByRole('combobox', { name: 'Grupo' })).not.toBeInTheDocument();
  });

  it.each([
    ['management', managementOnlyUser],
    ['management who also coach', managementCoach],
  ])('lets %s filter the week by group, deactivated groups included', async (_, actor) => {
    mockSession(actor);
    const groups = mockGroupList([sub14, retired]);
    const calls = mockWeek(() => FILLED);
    const { router } = renderRoutes('/semana');
    const user = userEvent.setup();

    const filter = await screen.findByRole('combobox', { name: 'Grupo' });
    await loaded(user, filter, 'Grupo antigo (desativado)');
    await pick(user, filter, sub14.id);

    await waitFor(() => expect(calls.at(-1)?.url.searchParams.get('groupId')).toBe(sub14.id));
    expect(router.state.location.search).toContain(`groupId=${sub14.id}`);
    expect(groups[0]?.url.searchParams.get('active')).toBe('all');

    await pick(user, filter, '');
    await waitFor(() => expect(router.state.location.search).not.toContain('groupId'));
  });
});

describe('"Grupo" in the week filter (DEV-182)', () => {
  it('offers "Todos os grupos" and marks a deactivated one', async () => {
    mockSession(managementOnlyUser);
    mockGroupList([sub14, retired]);
    mockWeek(() => FILLED);
    renderRoutes('/semana');
    const user = userEvent.setup();

    const filter = await screen.findByRole('combobox', { name: 'Grupo' });

    await inList(user, filter, async (list) => {
      expect(await within(list).findByRole('option', { name: 'Todos os grupos' })).toBeVisible();
      expect(within(list).getByRole('option', { name: 'Grupo antigo (desativado)' })).toBeVisible();
    });
  });
});
