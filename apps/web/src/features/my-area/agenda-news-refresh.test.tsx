import { getApiTrainingsByIdOptions } from '@escolinha/api-client';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { ASSIGNMENT_ID, useFixedWeek } from '@/features/trainings/assignment-fixtures';
import {
  athleteWeek,
  athleteWeekItem,
  feedback,
  mockAthleteWeek,
  mockSeen,
  mockThread,
  recordingTraining,
  thread,
  comment,
  type WeekItem,
} from '@/features/trainings/feedback-fixtures';
import { mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts } from '@/test/render-routes';
import { MARIA_ID, PEDRO_ID, derivedUser, maria, mockAthletes, pedro } from './test-fixtures';
import { AgendaNews } from './agenda-tab';
import {
  productionQueryClient,
  regainFocus,
  renderRoutesAsInProduction,
} from './production-client';

useFixedWeek();

beforeEach(() => {
  localStorage.clear();
  mockAthletes([maria, pedro]);
});

const agendaTab = () => screen.findByRole('tab', { name: /^Agenda/ });
const card = (title: string) => screen.findByRole('link', { name: new RegExp(title) });

/** Maria's current week answers with the items of `box`, which a test changes between reads. */
function mockMariasWeek(box: { items: WeekItem[] }) {
  return mockAthleteWeek((id, week) => athleteWeek(id, id === MARIA_ID ? box.items : [], week));
}

describe('the news badges when the app regains focus (DEV-177)', () => {
  // Alone, without the "Área" switcher: it asks for the same week on focus and would hide a miss.
  it('refetches the badge on "Agenda"', async () => {
    mockSession(derivedUser([maria]));
    const box = { items: [athleteWeekItem({ seen: false })] };
    mockMariasWeek(box);
    render(
      <QueryClientProvider client={productionQueryClient(0)}>
        <AgendaNews athleteId={MARIA_ID} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('1 novidade')).toBeInTheDocument();

    box.items = [athleteWeekItem({ seen: false, unreadComments: 2 })];
    regainFocus();

    expect(await screen.findByText('3 novidades')).toBeInTheDocument();
  });

  it('refetches the count of the other areas in the "Área" switcher', async () => {
    mockSession(derivedUser([maria, pedro]));
    const state = { pedro: 1 };
    // Pedro's week is only read by the switcher: nothing else on screen asks for it.
    mockAthleteWeek((id, week) =>
      athleteWeek(
        id,
        id === PEDRO_ID ? [athleteWeekItem({ seen: true, unreadComments: state.pedro })] : [],
        week,
      ),
    );
    renderRoutesAsInProduction(`/minha-area/${MARIA_ID}`, { staleTime: 0 });
    expect(await screen.findByText('1 novidade em outras áreas')).toBeInTheDocument();

    state.pedro = 4;
    regainFocus();

    expect(await screen.findByText('4 novidades em outras áreas')).toBeInTheDocument();
  });
});

describe('what is asked again when the training screens open (DEV-177)', () => {
  it('asks for the week again when the "Agenda" tab is opened again', async () => {
    mockSession(derivedUser([maria]));
    const calls = mockMariasWeek({ items: [athleteWeekItem()] });
    renderRoutesAsInProduction(`/minha-area/${MARIA_ID}?aba=agenda`);
    const user = userEvent.setup();
    await card('Velocidade e saída');
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    const before = calls.length;

    await user.click(await screen.findByRole('tab', { name: 'Esporte' }));
    await user.click(await agendaTab());
    await card('Velocidade e saída');

    // Data is still fresh (30 s): only the tab asking on mount explains the new request.
    await waitFor(() => expect(calls.length).toBeGreaterThan(before));
  });

  it('asks for the comment thread again each time a training is opened', async () => {
    mockSession(derivedUser([maria]));
    mockSeen();
    mockMariasWeek({ items: [athleteWeekItem({ feedback: feedback() })] });
    const { calls } = mockThread(thread([comment()]));
    renderRoutesAsInProduction(`/minha-area/${MARIA_ID}?aba=agenda&treino=${ASSIGNMENT_ID}`);
    const user = userEvent.setup();
    expect(await screen.findByText('Boa saída!')).toBeVisible();
    expect(calls).toHaveLength(1);

    await user.click(screen.getByRole('link', { name: 'Voltar à semana' }));
    await user.click(await card('Velocidade e saída'));

    expect(await screen.findByText('Boa saída!')).toBeVisible();
    await waitFor(() => expect(calls).toHaveLength(2));
  });
});

describe('the "seen" write (DEV-177)', () => {
  it('is not sent for a training that was already seen', async () => {
    mockSession(derivedUser([maria]));
    const seen = mockSeen();
    const calls = mockMariasWeek({ items: [athleteWeekItem({ seen: true })] });
    mockThread();
    renderRoutesAsInProduction(`/minha-area/${MARIA_ID}?aba=agenda&treino=${ASSIGNMENT_ID}`);

    await screen.findByRole('heading', { level: 2, name: 'Velocidade e saída' });
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));

    expect(seen).toHaveLength(0);
  });

  it('is sent once: opening the same training again, now seen, does not send it again', async () => {
    mockSession(derivedUser([maria]));
    const box = { items: [athleteWeekItem({ seen: false })] };
    mockMariasWeek(box);
    mockThread();
    const seen = mockSeen(() => {
      box.items = [athleteWeekItem({ seen: true })];
    });
    renderRoutesAsInProduction(`/minha-area/${MARIA_ID}?aba=agenda&treino=${ASSIGNMENT_ID}`);
    const user = userEvent.setup();
    await waitFor(() => expect(seen).toHaveLength(1));

    await user.click(await screen.findByRole('link', { name: 'Voltar à semana' }));
    await user.click(await card('Velocidade e saída'));
    await screen.findByRole('heading', { level: 2, name: 'Velocidade e saída' });

    expect(seen).toHaveLength(1);
  });
});

describe('after an answer is sent (DEV-177)', () => {
  it('marks the trainings and the assignments as outdated', async () => {
    mockSession(derivedUser([maria]));
    mockSeen();
    mockThread();
    mockMariasWeek({ items: [athleteWeekItem({ seen: true })] });
    server.use(
      http.put(`*/api/assignments/${ASSIGNMENT_ID}/feedback/${MARIA_ID}`, () =>
        HttpResponse.json(feedback()),
      ),
    );
    const { queryClient } = renderRoutesAsInProduction(
      `/minha-area/${MARIA_ID}?aba=agenda&treino=${ASSIGNMENT_ID}`,
    );
    const user = userEvent.setup();
    // What the coach's screens hold in the cache while the athlete answers on the same device.
    const training = getApiTrainingsByIdOptions({ path: { id: 'training-1' } }).queryKey;
    queryClient.setQueryData(training, recordingTraining());
    await user.click(await screen.findByRole('radio', { name: 'Feito' }));

    await user.click(await screen.findByRole('button', { name: 'Enviar resposta' }));

    await inToasts().findByText('Resposta enviada.');
    expect(queryClient.getQueryState(training)?.isInvalidated).toBe(true);
  });
});
