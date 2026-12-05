import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ASSIGNMENT_ID,
  detail,
  mockAssignment,
  mockWeek,
  useFixedWeek,
  weekAssignment,
  weekPayload,
} from './assignment-fixtures';
import {
  JUMP_ITEM,
  SPRINT_ITEM,
  answer,
  comment,
  feedback,
  mockAnswers,
  mockThread,
  recordingTraining,
  thread,
} from './feedback-fixtures';
import { errorBody, mockTraining, ownerUser } from './test-fixtures';

useFixedWeek();

const PATH = `/atribuicoes/${ASSIGNMENT_ID}`;

const bruno = answer({
  unreadComments: 2,
  feedback: feedback({
    rpe: 7,
    mood: 'good',
    hasPain: true,
    painLocation: 'panturrilha direita',
    comment: 'Senti no fim',
    results: [
      { itemId: SPRINT_ITEM, setNumber: 1, text: '14,2' },
      { itemId: SPRINT_ITEM, setNumber: 2, text: '1\'05"3' },
      { itemId: JUMP_ITEM, setNumber: 1, text: '5.2' },
    ],
  }),
});

const ana = answer({
  athleteId: 'athlete-ana',
  fullName: 'Ana Lima',
  feedback: feedback({ completed: false, rpe: null, mood: null as never, hasPain: null }),
});

function openAnswers(answers = [ana, bruno]) {
  mockSession(ownerUser);
  mockAssignment(detail());
  mockTraining(recordingTraining());
  const box = mockAnswers(answers);
  const rendered = renderRoutes(PATH);
  return { ...rendered, box, user: userEvent.setup() };
}

const card = async (name: string) =>
  within(await screen.findByRole('list', { name: 'Respostas' })).getByRole('listitem', { name });

describe('the answers of a scheduled training', () => {
  it('shows each answer, with marks formatted for display', async () => {
    openAnswers();

    const first = await card('Bruno Souza');
    expect(first).toHaveTextContent('Feito');
    expect(first).toHaveTextContent('Esforço: 7 de 10');
    expect(first).toHaveTextContent('Humor: Bem');
    expect(first).toHaveTextContent('Dor: panturrilha direita');
    expect(first).toHaveTextContent('Senti no fim');
    const sprints = within(first).getByRole('list', { name: 'Marcas em Tiros de 100 m' });
    expect(sprints).toHaveTextContent('Repetição 1: 14"20');
    expect(sprints).toHaveTextContent('Repetição 2: 1:05,30');
    expect(
      within(first).getByRole('list', { name: 'Marcas em Salto em distância' }),
    ).toHaveTextContent('Repetição 1: 5,20 m');

    const second = await card('Ana Lima');
    expect(second).toHaveTextContent('Não feito');
    expect(second).not.toHaveTextContent('Esforço');
    expect(second).not.toHaveTextContent('Humor');
    expect(second).not.toHaveTextContent('Dor');
    expect(within(second).queryByRole('list')).not.toBeInTheDocument();
  });

  it('marks the answers with unread comments and clears the mark once the thread is opened', async () => {
    const { box, user } = openAnswers();
    mockThread(thread([comment({ body: 'Como foi?' })]), () => {
      box.box.answers = [ana, { ...bruno, unreadComments: 0 }];
    });

    const unread = await card('Bruno Souza');
    expect(unread).toHaveTextContent('2 comentários novos');
    expect(await card('Ana Lima')).not.toHaveTextContent('comentários novos');
    expect(screen.queryByText('Como foi?')).not.toBeInTheDocument();
    const toggle = within(unread).getByRole('button', { name: /^Comentários/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await user.click(toggle);

    expect(await screen.findByText('Como foi?')).toBeVisible();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await waitFor(async () =>
      expect(await card('Bruno Souza')).not.toHaveTextContent('comentários novos'),
    );
  });

  it('says when nobody answered yet', async () => {
    openAnswers([]);

    expect(await screen.findByText('Ninguém respondeu ainda.')).toBeVisible();
  });

  it('shows an error that can be tried again', async () => {
    mockSession(ownerUser);
    mockAssignment(detail());
    mockTraining(recordingTraining());
    let failing = true;
    server.use(
      http.get('*/api/assignments/:id/feedback', () =>
        failing
          ? HttpResponse.json(errorBody('internal_error', 'x'), { status: 500 })
          : HttpResponse.json([ana]),
      ),
    );
    renderRoutes(PATH);
    const user = userEvent.setup();

    expect(await screen.findByText('Não foi possível carregar as respostas.')).toBeVisible();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await card('Ana Lima')).toBeVisible();
  });
});

describe('unread comments in Minha semana', () => {
  it('marks the cards that have them', async () => {
    mockSession(ownerUser);
    mockWeek(() => weekPayload([weekAssignment({ unreadComments: 3 })]));

    renderRoutes('/semana');

    const region = await screen.findByRole('region', { name: 'quarta-feira, 02/12' });
    expect(within(region).getByRole('link', { name: /Velocidade/ })).toHaveTextContent(
      '3 comentários novos',
    );
  });
});
