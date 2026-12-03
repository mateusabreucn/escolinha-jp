import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ASSIGNMENT_ID,
  OTHER_ASSIGNMENT_ID,
  WEEK,
  useFixedWeek,
} from '@/features/trainings/assignment-fixtures';
import {
  athleteWeek,
  athleteWeekItem,
  feedback,
  mockAthleteWeek,
  mockSeen,
  mockThread,
  thread,
} from '@/features/trainings/feedback-fixtures';
import { errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  MARIA_ID,
  PEDRO_ID,
  derivedUser,
  maria,
  mockAthletes,
  pedro,
  staffUser,
} from './test-fixtures';

useFixedWeek();

beforeEach(() => {
  localStorage.clear();
  mockAthletes([maria, pedro]);
});

const PATH = `/minha-area/${MARIA_ID}?aba=treinos`;

const news = () => athleteWeekItem({ seen: false, unreadComments: 2, feedback: feedback() });

const individual = () =>
  athleteWeekItem({
    id: OTHER_ASSIGNMENT_ID,
    date: '2026-12-04',
    startTime: null,
    endTime: null,
    location: null,
    group: null,
    training: { ...athleteWeekItem().training, id: 'training-other', title: 'Força' },
  });

const treinosTab = () => screen.findByRole('tab', { name: /^Treinos/ });
const card = (title: string) => screen.findByRole('link', { name: new RegExp(title) });

describe('Minha área, aba Treinos', () => {
  it('lists the week as cards per day with when, where, group, news and answer', async () => {
    mockSession(derivedUser([maria]));
    const calls = mockAthleteWeek((id, week) => athleteWeek(id, [news(), individual()], week));

    renderRoutes(PATH);

    expect(await treinosTab()).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('30/11/2026 a 06/12/2026')).toBeInTheDocument();
    const wednesday = await screen.findByRole('region', { name: 'quarta-feira, 02/12' });
    const first = within(wednesday).getByRole('link');
    expect(first).toHaveTextContent('Velocidade e saída');
    expect(first).toHaveTextContent('Sub-14 manhã');
    expect(first).toHaveTextContent('19:00 às 20:30');
    expect(first).toHaveTextContent('Pista da Prefeitura');
    expect(first).toHaveTextContent('Novo');
    expect(first).toHaveTextContent('Respondido');
    expect(first).toHaveTextContent('2 comentários novos');
    const friday = screen.getByRole('region', { name: 'sexta-feira, 04/12' });
    const second = within(friday).getByRole('link');
    expect(second).toHaveTextContent('Força');
    expect(second).toHaveTextContent('Treino individual');
    expect(second).toHaveTextContent('Sem horário');
    expect(second).toHaveTextContent('Sem local');
    expect(second).toHaveTextContent('Sem resposta');
    expect(second).not.toHaveTextContent('Novo');
    expect(second).not.toHaveTextContent('comentário');
    expect(calls[0]?.url.searchParams.get('week')).toBe(WEEK);
  });

  it('badges the tab with the news of this week: unopened trainings plus unread comments', async () => {
    mockSession(derivedUser([maria]));
    mockAthleteWeek((id, week) => athleteWeek(id, [news(), individual()], week));

    renderRoutes(`/minha-area/${MARIA_ID}`);

    await waitFor(async () =>
      expect(await treinosTab()).toHaveAccessibleName('Treinos 3 novidades'),
    );
  });

  it('shows no badge when nothing is new', async () => {
    mockSession(derivedUser([maria]));
    mockAthleteWeek((id, week) => athleteWeek(id, [individual()], week));

    renderRoutes(PATH);

    await card('Força');
    expect(await treinosTab()).toHaveAccessibleName('Treinos');
  });

  it('marks a training seen and its comments read when its card is opened, clearing the badges', async () => {
    mockSession(derivedUser([maria]));
    const state = { seen: false, unread: 2 };
    mockAthleteWeek((id, week) =>
      athleteWeek(id, [{ ...news(), seen: state.seen, unreadComments: state.unread }], week),
    );
    const seen = mockSeen(() => {
      state.seen = true;
    });
    mockThread(thread(), () => {
      state.unread = 0;
    });
    const { router } = renderRoutes(PATH);
    const user = userEvent.setup();

    await user.click(await card('Velocidade e saída'));

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Velocidade e saída' }),
    ).toBeVisible();
    expect(router.state.location.search).toContain(`treino=${ASSIGNMENT_ID}`);
    await waitFor(() => expect(seen).toHaveLength(1));
    expect(seen[0]?.url.pathname).toBe(`/api/assignments/${ASSIGNMENT_ID}/seen`);
    await waitFor(async () => expect(await treinosTab()).toHaveAccessibleName('Treinos'));

    await user.click(screen.getByRole('link', { name: 'Voltar à semana' }));

    const opened = await card('Velocidade e saída');
    expect(opened).not.toHaveTextContent('Novo');
    expect(opened).not.toHaveTextContent('comentários novos');
    expect(seen).toHaveLength(1);
  });

  it('moves between weeks and comes back to this one', async () => {
    mockSession(derivedUser([maria]));
    const calls = mockAthleteWeek();
    const { router } = renderRoutes(PATH);
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Próxima semana' }));

    expect(await screen.findByText('07/12/2026 a 13/12/2026')).toBeInTheDocument();
    await waitFor(() => expect(calls.at(-1)?.url.searchParams.get('week')).toBe('2026-W50'));
    expect(router.state.location.search).toContain('aba=treinos');
    expect(router.state.location.search).toContain('week=2026-W50');

    await user.click(screen.getByRole('button', { name: 'Esta semana' }));
    expect(await screen.findByText('30/11/2026 a 06/12/2026')).toBeInTheDocument();
  });

  it('says when the week has no training', async () => {
    mockSession(derivedUser([maria]));
    mockAthleteWeek();

    renderRoutes(PATH);

    expect(await screen.findByText('Nenhum treino nesta semana.')).toBeVisible();
  });

  it('shows loading, then an error that can be tried again', async () => {
    mockSession(derivedUser([maria]));
    let failing = true;
    server.use(
      http.get('*/api/athletes/:id/week', () =>
        failing
          ? HttpResponse.json(errorBody('internal_error', 'x'), { status: 500 })
          : HttpResponse.json(athleteWeek(MARIA_ID, [individual()])),
      ),
    );
    renderRoutes(PATH);
    const user = userEvent.setup();

    expect(await screen.findByText('Não foi possível carregar os treinos.')).toBeVisible();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await card('Força')).toBeVisible();
  });

  it("shows each child's own week as a guardian switches between them", async () => {
    mockSession(derivedUser([maria, pedro]));
    mockAthleteWeek((id, week) =>
      athleteWeek(
        id,
        [
          athleteWeekItem({
            training: {
              ...athleteWeekItem().training,
              title: id === MARIA_ID ? 'Treino da Maria' : 'Treino do Pedro',
            },
          }),
        ],
        week,
      ),
    );
    const { router } = renderRoutes(PATH);
    const user = userEvent.setup();

    expect(await card('Treino da Maria')).toBeVisible();
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Área' }), PEDRO_ID);

    expect(await card('Treino do Pedro')).toBeVisible();
    expect(screen.queryByText('Treino da Maria')).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/minha-area/${PEDRO_ID}`);
    expect(router.state.location.search).toContain('aba=treinos');

    await user.selectOptions(await screen.findByRole('combobox', { name: 'Área' }), MARIA_ID);
    expect(await card('Treino da Maria')).toBeVisible();
    expect(screen.queryByText('Treino do Pedro')).not.toBeInTheDocument();
  });

  it('drops the opened training when the guardian switches child, keeping the week', async () => {
    mockSession(derivedUser([maria, pedro]));
    mockAthleteWeek((id, week) => athleteWeek(id, [athleteWeekItem()], week));
    const { router } = renderRoutes(`${PATH}&week=${WEEK}&treino=${ASSIGNMENT_ID}`);
    const user = userEvent.setup();

    await screen.findByRole('heading', { level: 2, name: 'Velocidade e saída' });
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Área' }), PEDRO_ID);

    await waitFor(() => expect(router.state.location.pathname).toBe(`/minha-area/${PEDRO_ID}`));
    expect(router.state.location.search).toBe(`?aba=treinos&week=${WEEK}`);
  });

  it('says when the training in the address is not in the week', async () => {
    mockSession(derivedUser([maria]));
    mockAthleteWeek();

    renderRoutes(`${PATH}&treino=${ASSIGNMENT_ID}`);

    expect(await screen.findByText('Este treino não está nesta semana.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Voltar à semana' })).toBeVisible();
  });

  it('has no Treinos tab on the staff athlete page', async () => {
    mockSession(staffUser());

    renderRoutes(`/atletas/${MARIA_ID}`);

    await screen.findByRole('tab', { name: 'Dados' });
    expect(screen.queryByRole('tab', { name: /^Treinos/ })).not.toBeInTheDocument();
  });
});
