import { act, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chooseSignOut } from '@/test/account-menu';
import { errorBody, mockNoSession } from '@/test/api-mocks';
import { deferred } from '@/test/deferred';
import { server } from '@/test/msw-server';
import {
  MARIA,
  MARIA_ATHLETE,
  PEDRO_ATHLETE,
  chatCoach,
  fakeChatApi,
  mariaUser,
  message,
} from './test-fixtures';
import { field, inChat, openChat } from './test-render';

afterEach(() => vi.restoreAllMocks());

const SECRETS = ['recebida-7f3a', 'enviada-91bc', 'rascunho-c44d', 'falhou-e2d0'];

/** Everything the browser would keep after this page is gone. */
async function stored(): Promise<string> {
  const parts = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })];
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(name!);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error!);
    });
    for (const store of db.objectStoreNames) {
      parts.push(
        await new Promise<string>((resolve, reject) => {
          const all = db.transaction(store).objectStore(store).getAll();
          all.onsuccess = () => resolve(JSON.stringify(all.result));
          all.onerror = () => reject(all.error!);
        }),
      );
    }
    db.close();
  }
  return parts.join('\n');
}

/** A chat with a received, a sent and a failed message, and a draft. */
async function usedChat() {
  const api = fakeChatApi(MARIA);
  api.add(MARIA_ATHLETE, [message({ body: SECRETS[0]! })]);
  const opened = await openChat(mariaUser);
  const { events } = opened;
  const send = () => events.click(inChat().getByRole('button', { name: 'Enviar' }));
  await events.type(await field(), SECRETS[1]!);
  await send();
  await waitFor(() => expect(inChat().queryByText('Enviando…')).not.toBeInTheDocument());
  api.state.nextSend = () => HttpResponse.error();
  await events.type(await field(), SECRETS[3]!);
  await send();
  await inChat().findByRole('button', { name: 'Tentar de novo' });
  await events.type(await field(), SECRETS[2]!);
  return { api, ...opened };
}

const cached = (queryClient: Awaited<ReturnType<typeof usedChat>>['queryClient']) =>
  JSON.stringify([
    queryClient
      .getQueryCache()
      .getAll()
      .map((query) => [query.queryKey, query.state.data]),
    queryClient
      .getMutationCache()
      .getAll()
      .map((mutation) => mutation.state),
  ]);

describe('Privacy of the chat', () => {
  it('writes no message and no draft to the browser or to the address', async () => {
    const { router } = await usedChat();
    const everything = `${await stored()}\n${JSON.stringify(router.state.location)}\n${document.cookie}`;
    for (const secret of SECRETS) expect(everything).not.toContain(secret);
  });

  it('forgets messages and drafts on sign-out', async () => {
    const { events, queryClient } = await usedChat();
    server.use(
      http.post('*/api/auth/logout', () => {
        mockNoSession();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await events.click(inChat().getByRole('button', { name: 'Fechar conversas' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await chooseSignOut(events);
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeVisible();
    for (const secret of SECRETS) {
      expect(document.body).not.toHaveTextContent(secret);
      expect(cached(queryClient)).not.toContain(secret);
    }
  });

  it('keeps nothing of a send that ends after the session did', async () => {
    const api = fakeChatApi(MARIA);
    api.add(MARIA_ATHLETE, [message({ body: SECRETS[0]! })]);
    const { events, router, queryClient } = await openChat(mariaUser);
    await events.type(await field(), SECRETS[1]!);
    const gate = deferred();
    server.use(
      http.post('*/api/chat/conversations/:id/messages', async () => {
        await gate.promise;
        return HttpResponse.json(message({ body: SECRETS[1]! }), { status: 201 });
      }),
    );
    await events.click(inChat().getByRole('button', { name: 'Enviar' }));
    server.use(
      http.get('*/api/auth/me', () =>
        HttpResponse.json(errorBody('unauthorized', 'Entre para continuar.'), { status: 401 }),
      ),
    );
    await act(() => router.navigate('/entrar'));
    await screen.findByRole('button', { name: 'Entrar' });
    gate.release();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    for (const secret of SECRETS) expect(cached(queryClient)).not.toContain(secret);
  });

  it('does not keep the draft of one athlete in the field of another', async () => {
    const api = fakeChatApi(MARIA);
    api.add(MARIA_ATHLETE);
    api.add(PEDRO_ATHLETE);
    const { events } = await openChat(chatCoach);
    await events.click(await inChat().findByRole('button', { name: /Maria Souza/ }));
    await events.type(await field(), SECRETS[2]!);
    await events.click(inChat().getByRole('button', { name: 'Voltar para as conversas' }));
    await events.click(await inChat().findByRole('button', { name: /Pedro Souza Lima/ }));
    expect(await field()).toHaveValue('');
    await events.click(inChat().getByRole('button', { name: 'Voltar para as conversas' }));
    const maria = await inChat().findByRole('button', { name: /Maria Souza/ });
    expect(within(maria).queryByText(SECRETS[2]!)).not.toBeInTheDocument();
    await events.click(maria);
    expect(await field()).toHaveValue(SECRETS[2]);
  });
});
