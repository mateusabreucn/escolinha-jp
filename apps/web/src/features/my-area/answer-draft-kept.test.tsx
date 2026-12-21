import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ASSIGNMENT_ID,
  OTHER_ASSIGNMENT_ID,
  useFixedWeek,
} from '@/features/trainings/assignment-fixtures';
import {
  athleteWeek,
  athleteWeekItem,
  feedback,
  mockAthleteWeek,
  mockSeen,
  mockThread,
  recordingTraining,
  type WeekItem,
} from '@/features/trainings/feedback-fixtures';
import { mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import { MARIA_ID, derivedUser, maria, mockAthletes } from './test-fixtures';

useFixedWeek();

beforeEach(() => {
  localStorage.clear();
  mockAthletes([maria]);
  mockSeen();
  mockThread();
});

const OPENED = `/minha-area/${MARIA_ID}?aba=agenda&treino=${ASSIGNMENT_ID}`;

const second = () =>
  athleteWeekItem({
    id: OTHER_ASSIGNMENT_ID,
    date: '2026-12-01',
    training: recordingTraining({ id: 'training-other', title: 'Saltos e arrancada' }),
  });

/** The week holds the trainings given; `box.items` is what the next read answers. */
function openTraining(items: WeekItem[] = [athleteWeekItem()]) {
  mockSession(derivedUser([maria]));
  const box = { items };
  mockAthleteWeek((id, week) => athleteWeek(id, box.items, week));
  return { ...renderRoutes(OPENED), box, user: userEvent.setup() };
}

const commentBox = () => screen.findByRole('textbox', { name: 'Comentário' });
const tab = (name: string | RegExp) => screen.findByRole('tab', { name });
const card = (title: string) => screen.findByRole('link', { name: new RegExp(title) });

describe('a half-typed answer (DEV-177)', () => {
  it('survives a visit to another profile tab and back to the same training', async () => {
    const { user } = openTraining();
    await user.click(await screen.findByRole('radio', { name: 'Feito' }));
    await user.type(await commentBox(), 'Senti a perna pesada');

    await user.click(await tab('Esporte'));
    await user.click(await tab(/^Agenda/));
    await user.click(await card('Velocidade e saída'));

    expect(await commentBox()).toHaveValue('Senti a perna pesada');
    expect(screen.getByRole('radio', { name: 'Feito' })).toBeChecked();
  });

  it('survives going back to the week and opening the same training again', async () => {
    const { user } = openTraining();
    await user.type(await commentBox(), 'Cansaço no fim');
    await user.type((await screen.findAllByRole('textbox', { name: 'Repetição 1' }))[0]!, '12"5');

    await user.click(screen.getByRole('link', { name: 'Voltar à semana' }));
    await user.click(await card('Velocidade e saída'));

    expect(await commentBox()).toHaveValue('Cansaço no fim');
    expect((await screen.findAllByRole('textbox', { name: 'Repetição 1' }))[0]).toHaveValue('12"5');
  });

  it('is kept per training: another training starts empty', async () => {
    const { user } = openTraining([athleteWeekItem(), second()]);
    await user.type(await commentBox(), 'Só deste treino');

    await user.click(screen.getByRole('link', { name: 'Voltar à semana' }));
    await user.click(await card('Saltos e arrancada'));

    expect(await commentBox()).toHaveValue('');
  });

  it('is dropped once the answer is sent: the saved answer fills the form again', async () => {
    const { user, box } = openTraining();
    server.use(
      http.put(`*/api/assignments/${ASSIGNMENT_ID}/feedback/${MARIA_ID}`, () => {
        box.items = [athleteWeekItem({ feedback: feedback({ comment: 'Como no servidor' }) })];
        return HttpResponse.json(feedback({ updatedAt: '2026-12-02T22:00:00.000Z' }));
      }),
    );
    await user.click(await screen.findByRole('radio', { name: 'Feito' }));
    await user.type(await commentBox(), 'Rascunho');
    await user.click(await screen.findByRole('button', { name: 'Enviar resposta' }));
    await inToasts().findByText('Resposta enviada.');

    await user.click(screen.getByRole('link', { name: 'Voltar à semana' }));
    await user.click(await card('Velocidade e saída'));

    await waitFor(async () => expect(await commentBox()).toHaveValue('Como no servidor'));
  });
});
