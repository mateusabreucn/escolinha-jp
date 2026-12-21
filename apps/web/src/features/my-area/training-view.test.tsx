import type { Feedback } from '@escolinha/api-client';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ASSIGNMENT_ID,
  deferred,
  mockWrite,
  useFixedWeek,
} from '@/features/trainings/assignment-fixtures';
import {
  JUMP_ITEM,
  SPRINT_ITEM,
  athleteWeek,
  athleteWeekItem,
  comment,
  feedback,
  mockAthleteWeek,
  mockSeen,
  mockThread,
  recordingTraining,
  thread,
  type WeekItem,
} from '@/features/trainings/feedback-fixtures';
import { block, item } from '@/features/trainings/test-fixtures';
import { server } from '@/test/msw-server';
import { mockSession } from '@/test/api-mocks';
import { athleteNews, mockAthleteNews } from '@/test/news-mocks';
import { renderRoutes } from '@/test/render-routes';
import { http, HttpResponse } from 'msw';
import { MARIA_ID, PEDRO_ID, derivedUser, maria, mockAthletes, pedro } from './test-fixtures';
import { inList, pick, pickIfEnabled } from '@/test/select';

useFixedWeek();

beforeEach(() => {
  localStorage.clear();
  mockAthletes([maria]);
  mockSeen();
  mockThread();
});

const PATH = `/minha-area/${MARIA_ID}?aba=treinos&treino=${ASSIGNMENT_ID}`;
const PUT_PATH = `/assignments/${ASSIGNMENT_ID}/feedback/${MARIA_ID}`;

/** The week holds one training; the returned box is what the next read answers. */
function openTraining(initial: Partial<WeekItem> = {}) {
  mockSession(derivedUser([maria]));
  const box = { item: athleteWeekItem(initial) };
  const weekCalls = mockAthleteWeek((id, week) => athleteWeek(id, [box.item], week));
  const rendered = renderRoutes(PATH);
  return { ...rendered, box, weekCalls, user: userEvent.setup() };
}

/** `PUT …/feedback/:athleteId`, recording the body. */
function mockPut(
  response: {
    status?: number;
    code?: string;
    message?: string;
    onSuccess?: () => void;
    hold?: Promise<void>;
  } = {},
) {
  const bodies: unknown[] = [];
  server.use(
    http.put(`*/api${PUT_PATH}`, async ({ request }) => {
      bodies.push(await request.json());
      await response.hold;
      if (response.code) {
        return HttpResponse.json(
          { error: { code: response.code, message: response.message ?? '' } },
          { status: response.status ?? 400 },
        );
      }
      response.onSuccess?.();
      return HttpResponse.json(feedback({ updatedAt: '2026-12-02T22:00:00.000Z' }));
    }),
  );
  return bodies;
}

const sprints = () => screen.findByRole('group', { name: 'Tiros de 100 m' });
const jump = () => screen.findByRole('group', { name: 'Salto em distância' });
const send = () => screen.findByRole('button', { name: /^(Enviar|Atualizar) resposta$/ });
const field = (group: HTMLElement, repetition: number) =>
  within(group).getByRole('textbox', { name: `Repetição ${repetition}` });

describe('the opened training', () => {
  it('shows when and where, the goal and the blocks and items', async () => {
    openTraining();

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Velocidade e saída' }),
    ).toBeVisible();
    expect(screen.getByText('quarta-feira, 02/12/2026')).toBeInTheDocument();
    expect(screen.getByText('19:00 às 20:30')).toBeInTheDocument();
    expect(screen.getByText('Pista da Prefeitura')).toBeInTheDocument();
    expect(screen.getByText('Sub-14 manhã')).toBeInTheDocument();
    expect(screen.getByText('Melhorar a saída dos blocos')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Itens de Parte principal' })).toHaveTextContent(
      'Tiros de 100 m',
    );
  });

  it('offers the PDF of a PDF training', async () => {
    openTraining({
      training: recordingTraining({
        mode: 'pdf',
        blocks: [],
        pdf: { name: 'treino.pdf', sizeBytes: 2048 },
      }),
    });

    expect(
      await screen.findByRole('link', { name: 'Abrir treino.pdf (abre em uma nova aba)' }),
    ).toBeVisible();
    // The upload control is a labelled file input, not a button.
    expect(screen.queryByLabelText(/^(Enviar|Trocar) PDF/)).not.toBeInTheDocument();
  });
});

describe('the answer form', () => {
  it('gives a recording item one field per repetition, with the measurement hint', async () => {
    openTraining();

    const group = await sprints();
    expect(within(group).getAllByRole('textbox')).toHaveLength(3);
    expect(field(group, 3)).toHaveAccessibleDescription(/12"5 ou 1:05,3\./);
    const jumps = await jump();
    expect(within(jumps).getAllByRole('textbox')).toHaveLength(1);
    expect(field(jumps, 1)).toHaveAccessibleDescription(/5,20/);
    expect(screen.queryByRole('group', { name: 'Corrida leve' })).not.toBeInTheDocument();
  });

  it('sends everything typed, leaving empty repetitions out', async () => {
    const { box, user } = openTraining();
    const bodies = mockPut({
      onSuccess: () => {
        box.item = athleteWeekItem({
          feedback: feedback({ updatedAt: '2026-12-02T22:00:00.000Z' }),
        });
      },
    });

    await user.click(await screen.findByRole('radio', { name: 'Feito' }));
    await pick(user, screen.getByRole('combobox', { name: 'Esforço (1 a 10)' }), '8');
    await pick(user, screen.getByRole('combobox', { name: 'Humor' }), 'great');
    await pick(user, screen.getByRole('combobox', { name: 'Sentiu dor?' }), 'yes');
    await user.type(screen.getByRole('textbox', { name: 'Onde doeu?' }), ' joelho ');
    await user.type(screen.getByRole('textbox', { name: 'Comentário' }), 'Cansei no fim');
    await user.type(field(await sprints(), 1), '14"2');
    await user.type(field(await sprints(), 3), '14,5');
    await user.type(field(await jump(), 1), '5,20');
    await user.click(await send());

    expect(await screen.findByText('Resposta enviada.')).toBeVisible();
    expect(bodies).toEqual([
      {
        completed: true,
        rpe: 8,
        mood: 'great',
        hasPain: true,
        painLocation: 'joelho',
        comment: 'Cansei no fim',
        results: [
          { itemId: SPRINT_ITEM, setNumber: 1, text: '14"2' },
          { itemId: SPRINT_ITEM, setNumber: 3, text: '14,5' },
          { itemId: JUMP_ITEM, setNumber: 1, text: '5,20' },
        ],
      },
    ]);
    expect(await screen.findByRole('button', { name: 'Atualizar resposta' })).toBeVisible();
  });

  it('sends only what is required when nothing else is filled in', async () => {
    const { user } = openTraining();
    const bodies = mockPut();

    await user.click(await screen.findByRole('radio', { name: 'Não feito' }));
    await pick(user, screen.getByRole('combobox', { name: 'Sentiu dor?' }), 'no');
    expect(screen.queryByRole('textbox', { name: 'Onde doeu?' })).not.toBeInTheDocument();
    await user.click(await send());

    await screen.findByText('Resposta enviada.');
    expect(bodies).toEqual([
      {
        completed: false,
        rpe: null,
        hasPain: false,
        painLocation: null,
        comment: null,
        results: [],
      },
    ]);
  });

  it('lets a linked guardian answer for that athlete', async () => {
    mockAthletes([pedro]);
    mockSession(derivedUser([pedro]));
    mockAthleteWeek((id, week) => athleteWeek(id, [athleteWeekItem()], week));
    const bodies: { athleteId: string; body: unknown }[] = [];
    server.use(
      http.put('*/api/assignments/:id/feedback/:athleteId', async ({ request, params }) => {
        bodies.push({ athleteId: String(params.athleteId), body: await request.json() });
        return HttpResponse.json(feedback());
      }),
    );
    renderRoutes(`/minha-area/${PEDRO_ID}?aba=treinos&treino=${ASSIGNMENT_ID}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole('radio', { name: 'Feito' }));
    await user.click(await send());

    expect(await screen.findByText('Resposta enviada.')).toBeVisible();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.athleteId).toBe(PEDRO_ID);
    expect(bodies[0]?.body).toMatchObject({ completed: true });
  });

  it('sends pain left unanswered as null, not as "no"', async () => {
    const { user } = openTraining();
    const bodies = mockPut();

    await user.click(await screen.findByRole('radio', { name: 'Feito' }));
    expect(screen.getByRole('combobox', { name: 'Sentiu dor?' })).toHaveValue('');
    await user.click(await send());

    await screen.findByText('Resposta enviada.');
    expect(bodies).toEqual([expect.objectContaining({ hasPain: null, painLocation: null })]);
  });

  it('asks whether the training was done before sending', async () => {
    const { user } = openTraining();
    const bodies = mockPut();

    await user.click(await send());

    expect(await screen.findByText('Escolha se o treino foi feito.')).toBeVisible();
    expect(bodies).toEqual([]);
  });

  it('puts the invalid_mark message on the repetition the API names', async () => {
    const { user } = openTraining();
    const message =
      'Marca inválida em "Tiros de 100 m", repetição 2. Escreva, por exemplo, 12"5 ou 1:05,3.';
    mockPut({ code: 'invalid_mark', message });

    await user.click(await screen.findByRole('radio', { name: 'Feito' }));
    await user.type(field(await sprints(), 1), '14');
    await user.type(field(await sprints(), 2), 'rápido');
    await user.click(await send());

    const bad = field(await sprints(), 2);
    await waitFor(() => expect(bad).toHaveAttribute('aria-invalid', 'true'));
    expect(bad).toHaveAccessibleDescription(new RegExp('repetição 2'));
    expect(bad).toHaveFocus();
    expect(field(await sprints(), 1)).not.toHaveAttribute('aria-invalid', 'true');
    expect(field(await jump(), 1)).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByText(message)).toHaveLength(1);
    expect(bad).toHaveValue('rápido');

    await user.type(bad, '1');
    expect(bad).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText(message)).not.toBeInTheDocument();
  });

  it('picks the refused one of two exercises with the same name', async () => {
    const twice = recordingTraining({
      blocks: [
        block({
          kind: 'main',
          items: [
            item({
              id: SPRINT_ITEM,
              exercise: 'Tiros',
              recordsResult: true,
              resultMeasurement: 'time',
            }),
            item({
              id: JUMP_ITEM,
              position: 2,
              exercise: 'Tiros',
              recordsResult: true,
              resultMeasurement: 'time',
            }),
          ],
        }),
      ],
    });
    const { user } = openTraining({ training: twice });
    mockPut({
      code: 'invalid_mark',
      message: 'Marca inválida em "Tiros", repetição 1. Escreva, por exemplo, 12"5 ou 1:05,3.',
    });

    await user.click(await screen.findByRole('radio', { name: 'Feito' }));
    const [first, second] = await screen.findAllByRole('textbox', { name: 'Repetição 1' });
    await user.type(first!, '12,5');
    await user.type(second!, 'abc');
    await user.click(await send());

    await waitFor(() => expect(second).toHaveAttribute('aria-invalid', 'true'));
    expect(first).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('keeps the message on the form when it names no field', async () => {
    const { user } = openTraining();
    mockPut({ code: 'invalid_mark', message: 'Marca inválida.' });

    await user.click(await screen.findByRole('radio', { name: 'Feito' }));
    await user.type(field(await sprints(), 1), 'abc');
    await user.click(await send());

    expect(await screen.findByRole('alert')).toHaveTextContent('Marca inválida.');
  });

  it('shows the API message for a result that no longer fits and reloads the training', async () => {
    const { user, weekCalls } = openTraining();
    mockPut({ code: 'invalid_result', message: 'Um dos resultados não pertence a este treino.' });

    await user.click(await screen.findByRole('radio', { name: 'Feito' }));
    const before = weekCalls.length;
    await user.click(await send());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Um dos resultados não pertence a este treino.',
    );
    await waitFor(() => expect(weekCalls.length).toBeGreaterThan(before));
  });

  it.each([
    [403, 'feedback_family_only', 'Só o(a) atleta ou um responsável pode responder a este treino.'],
    [409, 'feedback_not_open', 'A resposta a este treino abre no dia do treino.'],
    [404, 'assignment_not_found', 'Atribuição não encontrada.'],
  ])('shows the API message on %i %s', async (status, code, message) => {
    const { user } = openTraining();
    mockPut({ status, code, message });

    await user.click(await screen.findByRole('radio', { name: 'Feito' }));
    await user.click(await send());

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('keeps what was typed and shows a generic message on an unexpected failure', async () => {
    const { user } = openTraining();
    mockPut({ status: 500, code: 'internal_error', message: 'segredo' });

    await user.click(await screen.findByRole('radio', { name: 'Feito' }));
    await user.type(field(await sprints(), 1), '14');
    await user.click(await send());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível enviar a resposta. Tente novamente.',
    );
    expect(screen.queryByText('segredo')).not.toBeInTheDocument();
    expect(field(await sprints(), 1)).toHaveValue('14');
  });

  it('is filled with the sent answer and stays editable after a coach comment', async () => {
    mockThread(thread([comment()]));
    const { user } = openTraining({
      feedback: feedback({
        rpe: 5,
        mood: 'ok',
        hasPain: true,
        painLocation: 'panturrilha',
        comment: 'Foi bom',
        results: [{ itemId: SPRINT_ITEM, setNumber: 2, text: '15"1' }],
      }),
    });
    const bodies = mockPut();

    expect(await screen.findByText('Boa saída!')).toBeVisible();
    expect(screen.getByRole('radio', { name: 'Feito' })).toBeChecked();
    expect(screen.getByRole('combobox', { name: 'Esforço (1 a 10)' })).toHaveValue('5');
    expect(screen.getByRole('combobox', { name: 'Humor' })).toHaveValue('ok');
    expect(screen.getByRole('textbox', { name: 'Onde doeu?' })).toHaveValue('panturrilha');
    expect(screen.getByRole('textbox', { name: 'Comentário' })).toHaveValue('Foi bom');
    const second = field(await sprints(), 2);
    expect(second).toHaveValue('15"1');
    expect(second).toBeEnabled();

    await user.clear(second);
    await user.type(second, '14"9');
    await user.click(await screen.findByRole('button', { name: 'Atualizar resposta' }));

    await screen.findByText('Resposta enviada.');
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      results: [{ itemId: SPRINT_ITEM, setNumber: 2, text: '14"9' }],
    });
  });

  it('is closed with a note before the training date', async () => {
    openTraining({ date: '2026-12-04' });

    expect(
      await screen.findByText('A resposta abre no dia do treino, sexta-feira, 04/12/2026.'),
    ).toBeVisible();
    expect(screen.queryByRole('radio', { name: 'Feito' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /resposta$/ })).not.toBeInTheDocument();
  });

  it('is open on a past training', async () => {
    openTraining({ date: '2026-11-30' });

    expect(await screen.findByRole('radio', { name: 'Feito' })).toBeEnabled();
  });

  it('opens the comments only after an answer is sent', async () => {
    const { box, user } = openTraining();
    const state: { sent: Feedback | null } = { sent: null };
    mockPut({
      onSuccess: () => {
        state.sent = feedback({ updatedAt: '2026-12-02T22:00:00.000Z' });
        box.item = athleteWeekItem({ feedback: state.sent });
      },
    });

    expect(
      await screen.findByText('Os comentários abrem depois que a resposta for enviada.'),
    ).toBeVisible();
    await user.click(screen.getByRole('radio', { name: 'Feito' }));
    await user.click(await send());

    expect(await screen.findByRole('textbox', { name: 'Escreva um comentário' })).toBeVisible();
  });

  it('refreshes the week even when the athlete leaves while the answer is being sent', async () => {
    const gate = deferred();
    const { box, user } = openTraining();
    mockPut({
      hold: gate.promise,
      onSuccess: () => {
        box.item = athleteWeekItem({ feedback: feedback() });
      },
    });

    await user.click(await screen.findByRole('radio', { name: 'Feito' }));
    await user.click(await send());
    await user.click(screen.getByRole('link', { name: 'Voltar à semana' }));
    const card = await screen.findByRole('link', { name: /Velocidade e saída/ });
    expect(card).toHaveTextContent('Sem resposta');
    gate.release();

    await waitFor(() =>
      expect(screen.getByRole('link', { name: /Velocidade e saída/ })).toHaveTextContent(
        'Respondido',
      ),
    );
  });
});

/** The same training, answered again later (another device, or another person of the family). */
const answeredAt = (updatedAt: string, comment: string, title: string) =>
  athleteWeekItem({
    training: recordingTraining({ title }),
    feedback: feedback({ comment, updatedAt }),
  });

describe('a newer answer arriving from a refetch', () => {
  const FIRST = answeredAt('2026-12-02T20:00:00.000Z', 'primeira', 'Velocidade e saída');
  const NEWER = answeredAt('2026-12-02T21:00:00.000Z', 'mais nova', 'Velocidade e saída (revisto)');

  async function openAnswered() {
    const rendered = openTraining(FIRST);
    const comment = await screen.findByRole('textbox', { name: 'Comentário' });
    expect(comment).toHaveValue('primeira');
    /** The new title on screen shows that the refetched week was rendered. */
    const refetchNewer = async () => {
      rendered.box.item = NEWER;
      await act(() => rendered.queryClient.refetchQueries());
      await screen.findByRole('heading', { level: 2, name: 'Velocidade e saída (revisto)' });
    };
    return { ...rendered, comment, refetchNewer };
  }

  it('fills an untouched form', async () => {
    const { comment, refetchNewer } = await openAnswered();

    await refetchNewer();

    await waitFor(() => expect(comment).toHaveValue('mais nova'));
  });

  it('does not overwrite a form being typed', async () => {
    const { comment, refetchNewer, user } = await openAnswered();
    await user.type(comment, ' e minha');

    await refetchNewer();

    expect(comment).toHaveValue('primeira e minha');
  });
});

/** Each control of the answer form, with a later change someone could try to make to it. */
const LATER_CHANGES: [string, (user: UserEvent) => Promise<void>, () => void][] = [
  [
    'Feito / Não feito',
    (user) => user.click(screen.getByRole('radio', { name: 'Não feito' })),
    () => expect(screen.getByRole('radio', { name: 'Feito' })).toBeChecked(),
  ],
  [
    'the effort scale',
    (user) => pickIfEnabled(user, screen.getByRole('combobox', { name: 'Esforço (1 a 10)' }), '3'),
    () => expect(screen.getByRole('combobox', { name: 'Esforço (1 a 10)' })).toHaveValue('8'),
  ],
  [
    'the mood',
    (user) => pickIfEnabled(user, screen.getByRole('combobox', { name: 'Humor' }), 'ok'),
    () => expect(screen.getByRole('combobox', { name: 'Humor' })).toHaveValue('great'),
  ],
  [
    'the pain answer',
    (user) => pickIfEnabled(user, screen.getByRole('combobox', { name: 'Sentiu dor?' }), 'no'),
    () => expect(screen.getByRole('combobox', { name: 'Sentiu dor?' })).toHaveValue('yes'),
  ],
  [
    'where it hurt',
    (user) => user.type(screen.getByRole('textbox', { name: 'Onde doeu?' }), ' direito'),
    () => expect(screen.getByRole('textbox', { name: 'Onde doeu?' })).toHaveValue('joelho'),
  ],
  [
    'a mark',
    async (user) => user.type(field(await sprints(), 1), '9'),
    () =>
      expect(
        within(screen.getByRole('group', { name: 'Tiros de 100 m' })).getByRole('textbox', {
          name: 'Repetição 1',
        }),
      ).toHaveValue('14"2'),
  ],
  [
    'the comment',
    (user) => user.type(screen.getByRole('textbox', { name: 'Comentário' }), ' e depois'),
    () => expect(screen.getByRole('textbox', { name: 'Comentário' })).toHaveValue('antes'),
  ],
];

async function fillEverything(user: UserEvent) {
  await user.click(await screen.findByRole('radio', { name: 'Feito' }));
  await pick(user, screen.getByRole('combobox', { name: 'Esforço (1 a 10)' }), '8');
  await pick(user, screen.getByRole('combobox', { name: 'Humor' }), 'great');
  await pick(user, screen.getByRole('combobox', { name: 'Sentiu dor?' }), 'yes');
  await user.type(screen.getByRole('textbox', { name: 'Onde doeu?' }), 'joelho');
  await user.type(field(await sprints(), 1), '14"2');
  await user.type(screen.getByRole('textbox', { name: 'Comentário' }), 'antes');
}

describe('while the answer is being sent', () => {
  it.each(LATER_CHANGES)(
    'never reports as sent a later change to %s',
    async (_control, change, stillAsSent) => {
      const gate = deferred();
      const { user } = openTraining();
      const bodies = mockPut({ hold: gate.promise });

      await fillEverything(user);
      await user.click(await send());
      await screen.findByRole('button', { name: 'Enviando…' });
      await change(user);
      gate.release();

      expect(await screen.findByText('Resposta enviada.')).toBeVisible();
      stillAsSent();
      expect(bodies).toHaveLength(1);
      // Sent: the form takes changes again.
      await change(user);
      expect(screen.queryByText('Resposta enviada.')).not.toBeInTheDocument();
    },
  );

  it('keeps what was typed, editable again, when the send fails', async () => {
    const gate = deferred();
    const { user } = openTraining();
    mockPut({ hold: gate.promise, status: 500, code: 'internal_error' });

    await fillEverything(user);
    await user.click(await send());
    await screen.findByRole('button', { name: 'Enviando…' });
    gate.release();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível enviar a resposta. Tente novamente.',
    );
    const comment = screen.getByRole('textbox', { name: 'Comentário' });
    expect(comment).toHaveValue('antes');
    await user.type(comment, ' e depois');
    expect(comment).toHaveValue('antes e depois');
  });
});

// Keeps the shared write helper in the picture: a seen marker that fails never blocks the screen.
describe('the seen marker', () => {
  it('names the athlete whose area is open (DEV-326)', async () => {
    mockSession(derivedUser([maria]));
    mockAthleteWeek((id, week) => athleteWeek(id, [athleteWeekItem({ seen: false })], week));
    const calls = mockSeen();
    renderRoutes(PATH);

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.url.pathname).toBe(`/api/assignments/${ASSIGNMENT_ID}/seen`);
    expect(calls[0]?.url.searchParams.get('athleteId')).toBe(MARIA_ID);
  });

  it('asks nothing when the training is already seen (DEV-326)', async () => {
    const calls = mockSeen();
    openTraining({ seen: true });

    expect(await screen.findByRole('radio', { name: 'Feito' })).toBeVisible();
    expect(calls).toHaveLength(0);
  });

  it('keeps the badge of the other athlete after opening one training (DEV-326)', async () => {
    mockSession(derivedUser([maria, pedro]));
    const unseen = { [MARIA_ID]: true, [PEDRO_ID]: true };
    mockAthleteWeek((id, week) =>
      athleteWeek(id, [athleteWeekItem({ seen: !unseen[id as keyof typeof unseen] })], week),
    );
    mockAthleteNews((id) =>
      athleteNews(id, { total: unseen[id as keyof typeof unseen] ? 1 : 0, unopened: 1 }),
    );
    mockSeen();
    server.use(
      http.post('*/api/assignments/:id/seen', ({ request }) => {
        const athleteId = new URL(request.url).searchParams.get('athleteId');
        if (athleteId === MARIA_ID || athleteId === PEDRO_ID) unseen[athleteId] = false;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoutes(PATH);

    await waitFor(() => expect(unseen[MARIA_ID]).toBe(false));
    expect(unseen[PEDRO_ID]).toBe(true);
    await inList(userEvent.setup(), await screen.findByRole('combobox', { name: 'Área' }), (list) =>
      within(list).findByRole('option', { name: 'Área de Pedro (1 novidade)' }),
    );
  });

  it('does not break the training when it fails', async () => {
    mockWrite('post', `/assignments/${ASSIGNMENT_ID}/seen`, {
      status: 500,
      code: 'internal_error',
    });
    openTraining({ seen: false });

    expect(await screen.findByRole('radio', { name: 'Feito' })).toBeVisible();
  });
});

describe('the wording of one training (DEV-182)', () => {
  it('calls the target "Grupo"', async () => {
    openTraining();

    const term = await screen.findByText('Grupo', { selector: 'dt' });

    expect(term.nextElementSibling).toHaveTextContent('Sub-14 manhã');
  });

  it('asks "O treino foi feito?"', async () => {
    openTraining();

    expect(await screen.findByRole('group', { name: 'O treino foi feito?' })).toBeVisible();
  });
});
