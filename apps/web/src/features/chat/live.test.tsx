import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderRoutesAsInProduction } from '@/features/my-area/production-client';
import { mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { http, HttpResponse } from 'msw';
import {
  CAIO,
  MARIA,
  MARIA_ATHLETE,
  chatStaff,
  fakeChatApi,
  mariaUser,
  message,
} from './test-fixtures';
import { field, inChat, launcher, openChat, timelineItems } from './test-render';

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2026-12-02T18:00:00.000Z'));
});
afterEach(() => {
  visibility('visible');
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function visibility(state: 'visible' | 'hidden') {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  act(() => void window.dispatchEvent(new Event('visibilitychange')));
}
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const later = (n: number) => `2026-12-02T17:0${n}:00.000Z`;
const network = (state: 'offline' | 'online') =>
  act(() => void window.dispatchEvent(new Event(state)));

describe('Live updates', () => {
  it('shows a new message within seconds, once, and announces only it', async () => {
    const api = fakeChatApi(MARIA);
    const conversation = api.add(MARIA_ATHLETE, [message({ body: 'antiga' })]);
    await openChat(mariaUser);
    await inChat().findByText('antiga');
    const announcer = inChat().getByRole('status', { name: 'Novidades da conversa' });
    expect(announcer).toBeEmptyDOMElement();

    conversation.items.push(message({ body: 'nova!', at: later(1) }));
    await pass(5_500);
    await waitFor(() => expect(timelineItems()).toHaveLength(2));
    expect(announcer).toHaveTextContent('Nova mensagem de Caio Treinador: nova!');
    expect(announcer).not.toHaveTextContent('antiga');

    // `newerCursor` stays behind, so the same item comes again on every poll.
    await pass(11_000);
    expect(timelineItems()).toHaveLength(2);
  });

  it('asks again at once when more is waiting', async () => {
    const api = fakeChatApi(MARIA);
    const conversation = api.add(MARIA_ATHLETE, [message({ body: 'antiga' })]);
    api.state.pageSizeAfter = 2;
    await openChat(mariaUser);
    await inChat().findByText('antiga');
    for (let n = 1; n <= 5; n += 1) conversation.items.push(message({ at: later(n) }));
    await pass(5_500);
    await waitFor(() => expect(timelineItems()).toHaveLength(6));
  });

  it('sees what was deleted elsewhere when the window gets the focus back', async () => {
    const api = fakeChatApi(MARIA);
    const conversation = api.add(MARIA_ATHLETE, [
      message({ body: 'primeira', at: later(1) }),
      message({ body: 'segunda', at: later(2) }),
      message({ body: 'terceira', at: later(3) }),
    ]);
    await openChat(mariaUser);
    await inChat().findByText('primeira');
    conversation.items[0] = {
      ...conversation.items[0]!,
      body: null,
      deletedAt: later(4),
    } as (typeof conversation.items)[0];
    await pass(6_000);
    expect(inChat().getByText('primeira')).toBeVisible();
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(inChat().queryByText('primeira')).not.toBeInTheDocument());
    expect(inChat().getByText('Mensagem apagada')).toBeVisible();
  });

  it('refreshes the loaded page when the conversation is opened again', async () => {
    const api = fakeChatApi(MARIA);
    const conversation = api.add(MARIA_ATHLETE, [
      message({ body: 'primeira', at: later(1) }),
      message({ body: 'segunda', at: later(2) }),
      message({ body: 'terceira', at: later(3) }),
    ]);
    const { events } = await openChat(mariaUser);
    await inChat().findByText('primeira');
    await events.click(inChat().getByRole('button', { name: 'Fechar conversas' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    conversation.items[0] = {
      ...conversation.items[0]!,
      body: null,
      deletedAt: later(4),
    } as (typeof conversation.items)[0];
    await events.click(await launcher());
    await waitFor(() => expect(inChat().getByText('Mensagem apagada')).toBeVisible());
  });

  it('polls the open conversation about every 5 s and only the count when closed', async () => {
    const api = fakeChatApi(MARIA);
    api.add(MARIA_ATHLETE, [message()]);
    const { events } = await openChat(mariaUser);
    await field();
    const polls = () => api.callsTo('GET', MARIA_ATHLETE.id).filter((call) => call.query.after);
    await pass(20_500);
    expect(polls().length).toBeGreaterThanOrEqual(3);
    expect(polls().length).toBeLessThanOrEqual(5);

    await events.click(inChat().getByRole('button', { name: 'Fechar conversas' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    api.calls.length = 0;
    await pass(120_000);
    expect(new Set(api.calls.map((call) => call.path))).toEqual(new Set(['/chat/unread-count']));
    expect(api.calls.length).toBeGreaterThanOrEqual(2);
    expect(api.calls.length).toBeLessThanOrEqual(4);
  });

  it('asks nothing while the tab is hidden, and catches up when it is back', async () => {
    const api = fakeChatApi(MARIA);
    const conversation = api.add(MARIA_ATHLETE, [message()]);
    await openChat(mariaUser);
    await field();
    await pass(1_000);
    visibility('hidden');
    api.calls.length = 0;
    conversation.items.push(message({ body: 'enquanto isso', at: later(1) }));
    await pass(180_000);
    expect(api.calls).toEqual([]);
    visibility('visible');
    expect(await inChat().findByText('enquanto isso')).toBeVisible();
  });

  it('asks nothing while offline, and catches up when the signal returns', async () => {
    const api = fakeChatApi(MARIA);
    const conversation = api.add(MARIA_ATHLETE, [message()]);
    await openChat(mariaUser);
    await field();
    await pass(1_000);
    network('offline');
    api.calls.length = 0;
    conversation.items.push(message({ body: 'enquanto isso', at: later(1) }));
    await pass(180_000);
    expect(api.calls).toEqual([]);
    network('online');
    expect(await inChat().findByText('enquanto isso')).toBeVisible();
  });

  it('asks nothing on a public page', async () => {
    const api = fakeChatApi(MARIA);
    mockSession(mariaUser);
    renderRoutesAsInProduction('/entrar');
    await pass(120_000);
    expect(api.calls).toEqual([]);
  });
});

describe('Reading', () => {
  it('marks the conversation read up to its last item and clears the count', async () => {
    const api = fakeChatApi(MARIA);
    const last = message({ at: later(2) });
    api.add(MARIA_ATHLETE, [message({ at: later(1) }), last], { unread: 2 });
    mockSession(mariaUser);
    let weekReads = 0;
    server.use(
      http.get('*/api/athletes/:id/news', ({ params }) => {
        weekReads += 1;
        return HttpResponse.json({
          athleteId: params.id,
          from: '2026-11-18',
          to: '2026-12-09',
          unopened: 0,
          unreadComments: 0,
          total: 0,
          firstNewsDate: null,
          firstNewsWeek: null,
        });
      }),
    );
    await openChat(mariaUser);
    await field();
    expect(await screen.findByRole('button', { name: 'Conversas', hidden: true })).toBeVisible();
    expect(api.callsTo('PUT', '/read').map((call) => call.body)).toEqual([
      { type: 'message', id: last.id },
    ]);
    // The "Minha semana" badge counts the same training comments, so it is asked again.
    expect(weekReads).toBeGreaterThanOrEqual(2);
  });

  it('marks again only when something from someone else arrives', async () => {
    const api = fakeChatApi(MARIA);
    const conversation = api.add(MARIA_ATHLETE, [message()]);
    await openChat(mariaUser);
    await field();
    await pass(16_000);
    expect(api.callsTo('PUT', '/read')).toHaveLength(1);
    const next = message({ at: later(3) });
    conversation.items.push(next);
    await pass(6_000);
    await waitFor(() => expect(api.callsTo('PUT', '/read')).toHaveLength(2));
    expect(api.callsTo('PUT', '/read')[1]!.body).toEqual({ type: 'message', id: next.id });
  });

  it('shows staff a new count without a reload', async () => {
    const api = fakeChatApi(CAIO);
    const conversation = api.add(MARIA_ATHLETE);
    mockSession(chatStaff);
    renderRoutesAsInProduction('/minha-conta');
    await screen.findByRole('button', { name: 'Conversas' });
    conversation.unread = 3;
    await pass(46_000);
    expect(await screen.findByRole('button', { name: 'Conversas, 3 não lidas' })).toBeVisible();
  });
});
