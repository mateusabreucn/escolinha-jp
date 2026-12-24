import { act, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { derivedUser, pedro } from '@/features/my-area/test-fixtures';
import { errorBody } from '@/test/api-mocks';
import { deferred } from '@/test/deferred';
import { server } from '@/test/msw-server';
import {
  ASSIGNMENT,
  CAIO,
  MARIA,
  MARIA_ATHLETE,
  PEDRO_ATHLETE,
  answered,
  assigned,
  chatCoach,
  commented,
  fakeChatApi,
  mariaUser,
  message,
} from './test-fixtures';
import { field, inChat, openChat, stubWide, timelineItems } from './test-render';

afterEach(() => vi.unstubAllGlobals());

const send = () => inChat().getByRole('button', { name: 'Enviar' });
const LOST = () => HttpResponse.error();

/** Opens Maria's conversation as her coach, through the list. */
async function openAsCoach() {
  const opened = await openChat(chatCoach);
  await opened.events.click(await inChat().findByRole('button', { name: /Maria Souza/ }));
  await inChat().findByRole('textbox');
  return opened;
}

describe('Conversation: the timeline', () => {
  it('shows every type of item in order, separated by day', async () => {
    const api = fakeChatApi(MARIA);
    api.add(MARIA_ATHLETE, [
      assigned(),
      message({ body: 'Chega às 19h?' }),
      answered(),
      commented(),
      message({
        body: null,
        deletedAt: '2026-12-03T12:00:00.000Z',
        at: '2026-12-03T11:00:00.000Z',
      }),
    ]);
    await openChat(mariaUser);
    await field();

    const items = timelineItems();
    expect(items).toHaveLength(5);
    expect(items[0]).toHaveTextContent(/Treino agendado.*Tiros de 100 m/);
    expect(items[1]).toHaveTextContent(/Caio Treinador.*Chega às 19h\?.*12:00/);
    expect(items[2]).toHaveTextContent(/Feito.*Esforço: 7 de 10/);
    expect(items[3]).toHaveTextContent(/Tiros de 100 m.*Boa saída no segundo tiro!/);
    expect(items[4]).toHaveTextContent('Mensagem apagada');
    for (const day of [/01\/12\/2026/, /02\/12\/2026/, /03\/12\/2026/]) {
      expect(inChat().getByRole('separator', { name: day })).toBeInTheDocument();
    }
    expect(
      inChat().getByText('Treinadores, responsáveis e gestão veem esta conversa.'),
    ).toBeVisible();
  });

  it("opens the training in the family's agenda, and in the assignment for a coach", async () => {
    const api = fakeChatApi(MARIA);
    api.add(MARIA_ATHLETE, [assigned(), answered()]);
    await openChat(mariaUser);
    await field();
    const family = inChat().getAllByRole('link', { name: /Tiros de 100 m/ });
    expect(family).toHaveLength(2);
    for (const link of family) {
      expect(link).toHaveAttribute(
        'href',
        `/minha-area/${MARIA_ATHLETE.id}?aba=agenda&week=2026-W49&treino=${ASSIGNMENT.id}`,
      );
    }
  });

  it('opens the scheduled training for a coach', async () => {
    fakeChatApi(CAIO).add(MARIA_ATHLETE, [assigned()]);
    await openAsCoach();
    expect(inChat().getByRole('link', { name: /Tiros de 100 m/ })).toHaveAttribute(
      'href',
      `/atribuicoes/${ASSIGNMENT.id}`,
    );
  });

  it('shows the text as it was written: no HTML and no links', async () => {
    const body = '<img src=x onerror=alert(1)> https://example.com\nsegunda linha';
    fakeChatApi(MARIA).add(MARIA_ATHLETE, [message({ body })]);
    await openChat(mariaUser);
    await field();
    const [item] = timelineItems();
    expect(item!.textContent).toContain(body);
    expect(within(item!).queryByRole('link')).not.toBeInTheDocument();
    expect(item!.querySelector('img')).toBeNull();
  });

  it('loads older items on request and says when it cannot', async () => {
    const api = fakeChatApi(MARIA);
    api.add(
      MARIA_ATHLETE,
      Array.from({ length: 45 }, (_, n) =>
        message({
          body: `texto ${n + 1}.`,
          at: new Date(1764600000000 + n * 60_000).toISOString(),
        }),
      ),
    );
    const { events } = await openChat(mariaUser);
    await field();
    expect(timelineItems()).toHaveLength(30);
    server.use(
      http.get(
        '*/api/chat/conversations/:id',
        ({ request }) =>
          new URL(request.url).searchParams.has('before')
            ? HttpResponse.json(errorBody('internal', 'boom'), { status: 500 })
            : undefined,
        { once: true },
      ),
    );
    const older = () => inChat().getByRole('button', { name: 'Carregar mensagens anteriores' });
    await events.click(older());
    expect(
      await inChat().findByText('Não foi possível carregar as mensagens anteriores.'),
    ).toBeVisible();
    await events.click(older());
    await waitFor(() => expect(timelineItems()).toHaveLength(45));
    expect(timelineItems()[0]).toHaveTextContent('texto 1.');
    expect(
      inChat().queryByRole('button', { name: 'Carregar mensagens anteriores' }),
    ).not.toBeInTheDocument();
  });

  it('has loading, error and empty states', async () => {
    fakeChatApi(MARIA).add(MARIA_ATHLETE);
    const gate = deferred();
    server.use(
      http.get(
        '*/api/chat/conversations/:id',
        async () => {
          await gate.promise;
          return HttpResponse.json(errorBody('internal', 'boom'), { status: 500 });
        },
        { once: true },
      ),
    );
    const { events } = await openChat(mariaUser);
    expect(inChat().getByText('Carregando…')).toBeVisible();
    gate.release();
    expect(await inChat().findByText('Não foi possível carregar a conversa.')).toBeVisible();
    await events.click(inChat().getByRole('button', { name: 'Tentar novamente' }));
    expect(await inChat().findByText('Nenhuma mensagem ainda')).toBeVisible();
  });

  it('says a conversation is no longer available without showing what was there', async () => {
    const api = fakeChatApi(MARIA);
    api.add(MARIA_ATHLETE, [message({ body: 'texto antigo' })]);
    await openChat(mariaUser);
    expect(await inChat().findByText('texto antigo')).toBeVisible();
    api.remove(MARIA_ATHLETE.id);
    act(() => void window.dispatchEvent(new Event('focus')));
    expect(await inChat().findByText('Esta conversa não está mais disponível.')).toBeVisible();
    expect(inChat().queryByText('texto antigo')).not.toBeInTheDocument();
  });
});

describe('Conversation: writing', () => {
  it('shows the message at once as sending, then as sent', async () => {
    const api = fakeChatApi(MARIA);
    api.add(MARIA_ATHLETE);
    const { events } = await openChat(mariaUser);
    await events.type(await field(), '  Estou a caminho  ');
    const gate = deferred();
    server.use(
      http.post('*/api/chat/conversations/:id/messages', async () => void (await gate.promise), {
        once: true,
      }),
    );
    await events.click(send());
    expect(await field()).toHaveValue('');
    expect(inChat().getByText('Estou a caminho')).toBeVisible();
    expect(inChat().getByText('Enviando…')).toBeVisible();
    gate.release();
    await waitFor(() => expect(inChat().queryByText('Enviando…')).not.toBeInTheDocument());
    expect(timelineItems()).toHaveLength(1);
    expect(api.callsTo('POST', '/messages')[0]!.body).toMatchObject({ body: 'Estou a caminho' });
  });

  it('keeps a failed message and tries again with the same id, so it is stored once', async () => {
    const api = fakeChatApi(MARIA);
    const conversation = api.add(MARIA_ATHLETE);
    api.state.nextSend = LOST;
    const { events } = await openChat(mariaUser);
    await events.type(await field(), 'Cheguei');
    await events.click(send());
    expect(await inChat().findByText(/Não foi enviada/)).toBeVisible();
    expect(inChat().getByText('Cheguei')).toBeVisible();

    api.state.nextSend = 'store-then-fail';
    await events.click(inChat().getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(api.callsTo('POST', '/messages')).toHaveLength(2));
    // The answer of the second try was lost too, but the message is there: the third finds it.
    const again = await inChat().findByRole('button', { name: 'Tentar de novo' });
    await events.click(again);
    await waitFor(() =>
      expect(inChat().queryByRole('button', { name: 'Tentar de novo' })).not.toBeInTheDocument(),
    );
    const ids = api
      .callsTo('POST', '/messages')
      .map((call) => (call.body as { clientId: string }).clientId);
    expect(new Set(ids).size).toBe(1);
    expect(conversation.items).toHaveLength(1);
    expect(inChat().getAllByText('Cheguei')).toHaveLength(1);
  });

  it('can discard a message that failed', async () => {
    const api = fakeChatApi(MARIA);
    api.add(MARIA_ATHLETE);
    api.state.nextSend = LOST;
    const { events } = await openChat(mariaUser);
    await events.type(await field(), 'Cheguei');
    await events.click(send());
    await events.click(await inChat().findByRole('button', { name: 'Descartar' }));
    expect(inChat().queryByText('Cheguei')).not.toBeInTheDocument();
  });

  it("shows the API's reason when it refuses the message", async () => {
    const api = fakeChatApi(MARIA);
    api.add(MARIA_ATHLETE);
    const reason = 'Muitas mensagens em pouco tempo. Aguarde um minuto.';
    api.state.nextSend = () =>
      HttpResponse.json(errorBody('rate_limited', reason), { status: 429 });
    const { events } = await openChat(mariaUser);
    await events.type(await field(), 'Oi');
    await events.click(send());
    expect(await inChat().findByText(reason)).toBeVisible();
  });

  it('sends with Enter from md and breaks the line with Shift+Enter', async () => {
    stubWide();
    const api = fakeChatApi(MARIA);
    api.add(MARIA_ATHLETE);
    const { events } = await openChat(mariaUser);
    await events.type(await field(), 'um{Shift>}{Enter}{/Shift}dois{Enter}');
    await waitFor(() => expect(api.callsTo('POST', '/messages')).toHaveLength(1));
    expect(api.callsTo('POST', '/messages')[0]!.body).toMatchObject({ body: 'um\ndois' });
  });

  it('breaks the line with Enter on a phone', async () => {
    const api = fakeChatApi(MARIA);
    api.add(MARIA_ATHLETE);
    const { events } = await openChat(mariaUser);
    await events.type(await field(), 'um{Enter}dois');
    expect(await field()).toHaveValue('um\ndois');
    expect(api.callsTo('POST', '/messages')).toHaveLength(0);
  });

  it('does not send an empty or too long text, and says why', async () => {
    fakeChatApi(MARIA).add(MARIA_ATHLETE);
    const { events } = await openChat(mariaUser);
    await field();
    expect(send()).toBeDisabled();
    await events.click(await field());
    await events.paste('a'.repeat(2001));
    expect(send()).toBeDisabled();
    expect(inChat().getByText(/limite de 2\.000 caracteres/)).toBeVisible();
  });

  it('says it is offline, keeps the text and does not send', async () => {
    const api = fakeChatApi(MARIA);
    api.add(MARIA_ATHLETE);
    const { events } = await openChat(mariaUser);
    await events.type(await field(), 'Sem sinal aqui');
    act(() => void window.dispatchEvent(new Event('offline')));
    expect(await inChat().findByText(/Você está sem internet/)).toBeVisible();
    expect(await field()).toHaveValue('Sem sinal aqui');
    expect(send()).toBeDisabled();
    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(send()).toBeEnabled());
    expect(api.callsTo('POST', '/messages')).toHaveLength(0);
  });

  it('tells a guardian who may only read why there is no field', async () => {
    fakeChatApi(MARIA).add(
      PEDRO_ATHLETE,
      [message({ body: 'Oi, Pedro' }), answered({ canComment: false })],
      {
        canPost: false,
      },
    );
    await openChat(derivedUser([pedro]));
    expect(await inChat().findByText('Oi, Pedro')).toBeVisible();
    expect(
      inChat().getByText(/só ele\(a\) escreve\. Você pode acompanhar a conversa\./),
    ).toBeVisible();
    expect(inChat().queryByRole('textbox')).not.toBeInTheDocument();
    expect(inChat().queryByRole('button', { name: /Responder/ })).not.toBeInTheDocument();
  });
});

describe('Conversation: answering a training', () => {
  const comments = '/feedback/' + MARIA_ATHLETE.id + '/comments';

  function mockComments(answer: () => Response | Promise<Response>) {
    const posts: unknown[] = [];
    server.use(
      http.post(
        '*/api/assignments/:id/feedback/:athleteId/comments',
        async ({ request, params }) => {
          posts.push({ id: params.id, athleteId: params.athleteId, body: await request.json() });
          return answer();
        },
      ),
    );
    return posts;
  }

  const stored = {
    id: 'c1000000-0000-4000-8000-0000000000ff',
    author: CAIO,
    body: 'Descanse amanhã',
    createdAt: '2026-12-03T12:00:00.000Z',
    editedAt: null,
    deletedAt: null,
    canEdit: true,
    canDelete: true,
  };

  it("posts to that training's comments, not to the chat", async () => {
    const api = fakeChatApi(CAIO);
    api.add(MARIA_ATHLETE, [answered()]);
    const posts = mockComments(() => HttpResponse.json(stored, { status: 201 }));
    const { events } = await openAsCoach();
    await events.click(inChat().getByRole('button', { name: /Responder/ }));
    const input = inChat().getByRole('textbox', { name: 'Comentário em Tiros de 100 m' });
    await events.type(input, 'Descanse amanhã');
    await events.click(send());
    expect(await inChat().findByText('Descanse amanhã')).toBeVisible();
    await waitFor(() => expect(inChat().queryByText('Enviando…')).not.toBeInTheDocument());
    expect(posts).toEqual([
      { id: ASSIGNMENT.id, athleteId: MARIA_ATHLETE.id, body: { body: 'Descanse amanhã' } },
    ]);
    expect(api.callsTo('POST', '/messages')).toHaveLength(0);
    expect(timelineItems().at(-1)).toHaveTextContent(/Tiros de 100 m.*Descanse amanhã/);
    // The next text is a message again.
    expect(await field()).toBeEnabled();
  });

  it('does not comment twice when the answer to the first try was lost', async () => {
    fakeChatApi(CAIO).add(MARIA_ATHLETE, [answered()]);
    const posts = mockComments(LOST);
    server.use(
      http.get(`*/api/assignments/:id${comments}`, () =>
        HttpResponse.json({ canPost: true, comments: [stored] }),
      ),
    );
    const { events } = await openAsCoach();
    await events.click(inChat().getByRole('button', { name: /Responder/ }));
    await events.type(inChat().getByRole('textbox'), 'Descanse amanhã');
    await events.click(send());
    await events.click(await inChat().findByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() =>
      expect(inChat().queryByRole('button', { name: 'Tentar de novo' })).not.toBeInTheDocument(),
    );
    expect(posts).toHaveLength(1);
    expect(inChat().getAllByText('Descanse amanhã')).toHaveLength(1);
  });

  it('goes back to a message when the comment is cancelled', async () => {
    fakeChatApi(CAIO).add(MARIA_ATHLETE, [answered()]);
    const { events } = await openAsCoach();
    await events.click(inChat().getByRole('button', { name: /Responder/ }));
    await events.click(inChat().getByRole('button', { name: 'Cancelar comentário' }));
    expect(await field()).toBeEnabled();
  });
});

describe('Conversation: order and refusals', () => {
  it('sends in the order written, one at a time', async () => {
    const api = fakeChatApi(MARIA);
    api.add(MARIA_ATHLETE);
    const { events } = await openChat(mariaUser);
    const gate = deferred();
    server.use(
      http.post('*/api/chat/conversations/:id/messages', async () => void (await gate.promise), {
        once: true,
      }),
    );
    await events.type(await field(), 'um');
    await events.click(send());
    await events.type(await field(), 'dois');
    await events.click(send());
    expect(inChat().getAllByText('Enviando…')).toHaveLength(2);
    expect(api.callsTo('POST', '/messages')).toHaveLength(0);
    gate.release();
    await waitFor(() => expect(inChat().queryByText('Enviando…')).not.toBeInTheDocument());
    expect(
      api.callsTo('POST', '/messages').map((call) => (call.body as { body: string }).body),
    ).toEqual(['um', 'dois']);
  });

  it('goes on sending with the chat closed, and shows the message when it opens again', async () => {
    const api = fakeChatApi(MARIA);
    api.add(MARIA_ATHLETE);
    api.state.nextSend = LOST;
    const { events } = await openChat(mariaUser);
    await events.type(await field(), 'Cheguei');
    await events.click(send());
    await events.click(inChat().getByRole('button', { name: 'Fechar conversas' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await events.click(await screen.findByRole('button', { name: /^Conversas/ }));
    expect(await inChat().findByRole('button', { name: 'Tentar de novo' })).toBeVisible();
    expect(inChat().getByText('Cheguei')).toBeVisible();
  });

  it('takes the field away when the API says the person may only read now', async () => {
    const api = fakeChatApi(MARIA);
    const conversation = api.add(PEDRO_ATHLETE);
    const { events } = await openChat(derivedUser([pedro]));
    await events.type(await field(), 'Oi');
    conversation.canPost = false;
    api.state.nextSend = () =>
      HttpResponse.json(errorBody('chat_read_only', 'Você pode só acompanhar.'), { status: 403 });
    await events.click(send());
    expect(await inChat().findByText('Você pode só acompanhar.')).toBeVisible();
    await waitFor(() => expect(inChat().queryByRole('textbox')).not.toBeInTheDocument());
    // The text is still there, to copy or discard.
    expect(inChat().getByText('Oi')).toBeVisible();
  });
});

describe('Conversation: deleting', () => {
  it('asks first and leaves "Mensagem apagada"', async () => {
    const api = fakeChatApi(MARIA);
    api.add(MARIA_ATHLETE, [message({ author: MARIA, body: 'Engano', canDelete: true })]);
    const { events } = await openChat(mariaUser);
    await events.click(await inChat().findByRole('button', { name: /Excluir mensagem/ }));
    const ask = screen.getByRole('alertdialog', { name: 'Excluir esta mensagem?' });
    expect(api.calls.filter((call) => call.method === 'DELETE')).toHaveLength(0);
    await events.click(within(ask).getByRole('button', { name: 'Cancelar' }));
    expect(inChat().getByText('Engano')).toBeVisible();

    await events.click(inChat().getByRole('button', { name: /Excluir mensagem/ }));
    await events.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Excluir' }),
    );
    expect(await inChat().findByText('Mensagem apagada')).toBeVisible();
    expect(inChat().queryByText('Engano')).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('offers it only where the API allows it', async () => {
    fakeChatApi(MARIA).add(MARIA_ATHLETE, [message()]);
    await openChat(mariaUser);
    await field();
    expect(inChat().queryByRole('button', { name: /Excluir mensagem/ })).not.toBeInTheDocument();
  });
});
