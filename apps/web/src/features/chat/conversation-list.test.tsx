import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { errorBody } from '@/test/api-mocks';
import { deferred } from '@/test/deferred';
import { server } from '@/test/msw-server';
import {
  CAIO,
  MARIA,
  MARIA_ATHLETE,
  PEDRO_ATHLETE,
  answered,
  assigned,
  chatCoach,
  chatStaff,
  commented,
  fakeChatApi,
  message,
} from './test-fixtures';
import { inChat, openChat } from './test-render';

const row = (name: RegExp) => inChat().findByRole('button', { name });

describe('Conversation list', () => {
  it('shows each athlete with the last item, its time and the unread count', async () => {
    const api = fakeChatApi(CAIO);
    api.add(MARIA_ATHLETE, [message({ author: MARIA, body: 'Posso faltar?' })], { unread: 120 });
    api.add(PEDRO_ATHLETE, [message({ body: 'Combinado' })]);
    await openChat(chatCoach);
    const first = await row(/Maria Souza/);
    expect(first).toHaveTextContent('Maria: Posso faltar?');
    expect(first).toHaveTextContent('02/12');
    expect(within(first).getByText('99+')).toBeVisible();
    expect(first).toHaveAccessibleName(/mais de 99 não lidas/);
    expect(await row(/Pedro Souza Lima/)).toHaveTextContent('Você: Combinado');
  });

  it('describes a last item that is not a message', async () => {
    const api = fakeChatApi(CAIO);
    const named = (n: number) => ({ id: `athlete-${n}`, fullName: `Atleta ${n}` });
    api.add(named(1), [assigned()]);
    api.add(named(2), [answered({ completed: false, effort: null })]);
    api.add(named(3), [commented()]);
    api.add(named(4), [message({ body: null, deletedAt: '2026-12-02T16:00:00.000Z' })]);
    api.add(named(5));
    await openChat(chatStaff);
    expect(await row(/Atleta 1/)).toHaveTextContent('Treino agendado: Tiros de 100 m');
    expect(await row(/Atleta 2/)).toHaveTextContent('Resposta: Não feito');
    expect(await row(/Atleta 3/)).toHaveTextContent('Caio comentou: Boa saída no segundo tiro!');
    expect(await row(/Atleta 4/)).toHaveTextContent('Mensagem apagada');
    expect(await row(/Atleta 5/)).toHaveTextContent('Nenhuma mensagem ainda');
  });

  it('searches for an athlete to start a conversation', async () => {
    const api = fakeChatApi(CAIO);
    api.add(MARIA_ATHLETE);
    api.add(PEDRO_ATHLETE);
    const { events } = await openChat(chatCoach);
    await row(/Maria Souza/);
    await events.type(inChat().getByRole('searchbox', { name: 'Buscar atleta' }), 'pedro');
    await waitFor(() =>
      expect(inChat().queryByRole('button', { name: /Maria Souza/ })).not.toBeInTheDocument(),
    );
    await events.click(await row(/Pedro Souza Lima/));
    expect(await inChat().findByText('Nenhuma mensagem ainda')).toBeVisible();
    expect(inChat().getByRole('textbox', { name: 'Mensagem' })).toBeEnabled();
  });

  it('says when no athlete matches', async () => {
    fakeChatApi(CAIO).add(MARIA_ATHLETE);
    const { events } = await openChat(chatCoach);
    await row(/Maria Souza/);
    await events.type(inChat().getByRole('searchbox'), 'zzz');
    expect(await inChat().findByText('Nenhum atleta com esse nome.')).toBeVisible();
  });

  it('loads the next page on request', async () => {
    const api = fakeChatApi(CAIO);
    for (let n = 1; n <= 25; n += 1) api.add({ id: `athlete-${n}`, fullName: `Atleta n${n}.` });
    const { events } = await openChat(chatStaff);
    await row(/Atleta n20\./);
    expect(inChat().queryByRole('button', { name: /Atleta n21\./ })).not.toBeInTheDocument();
    await events.click(inChat().getByRole('button', { name: 'Carregar mais' }));
    expect(await row(/Atleta n25\./)).toBeVisible();
    expect(inChat().queryByRole('button', { name: 'Carregar mais' })).not.toBeInTheDocument();
  });

  it('shows loading, then the error with a way to try again', async () => {
    const api = fakeChatApi(CAIO);
    api.add(MARIA_ATHLETE);
    const gate = deferred();
    server.use(
      http.get(
        '*/api/chat/conversations',
        async () => {
          await gate.promise;
          return HttpResponse.json(errorBody('internal', 'boom'), { status: 500 });
        },
        { once: true },
      ),
    );
    const { events } = await openChat(chatStaff);
    expect(inChat().getByText('Carregando…')).toBeVisible();
    gate.release();
    expect(await inChat().findByText('Não foi possível carregar as conversas.')).toBeVisible();
    expect(screen.queryByText('boom')).not.toBeInTheDocument();
    await events.click(inChat().getByRole('button', { name: 'Tentar novamente' }));
    expect(await row(/Maria Souza/)).toBeVisible();
  });
});
