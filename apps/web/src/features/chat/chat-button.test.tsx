import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { derivedUser, maria, pedro } from '@/features/my-area/test-fixtures';
import { renderRoutesAsInProduction } from '@/features/my-area/production-client';
import { mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import {
  CAIO,
  MARIA,
  MARIA_ATHLETE,
  PEDRO_ATHLETE,
  assigned,
  chatCoach,
  chatStaff,
  fakeChatApi,
  mariaUser,
  message,
} from './test-fixtures';
import { chat, field, inChat, launcher, openChat, stubWide } from './test-render';

afterEach(() => vi.unstubAllGlobals());

const PAGE = '/minha-conta';
const pageReady = () => screen.findByRole('heading', { level: 1, name: 'Minha conta' });

describe('Chat button: who sees it', () => {
  it.each([
    ['management', chatStaff],
    ['a coach with athletes', chatCoach],
    ['an athlete', mariaUser],
    ['a guardian', derivedUser([pedro])],
  ])('shows it to %s', async (_who, user) => {
    fakeChatApi(CAIO);
    mockSession(user);
    renderRoutesAsInProduction(PAGE);
    expect(await launcher()).toBeVisible();
  });

  it.each([
    ['a coach with no athletes', { ...chatCoach, coachedAthleteCount: 0 }],
    ['someone with no athlete and no role', derivedUser([])],
  ])('hides it from %s and asks nothing', async (_who, user) => {
    const api = fakeChatApi(CAIO);
    mockSession(user);
    renderRoutesAsInProduction(PAGE);
    await pageReady();
    expect(screen.queryByRole('button', { name: /^Conversas/ })).not.toBeInTheDocument();
    expect(api.calls).toEqual([]);
  });

  it.each(['/chamada/00000000-0000-4000-8000-000000000001', '/chamada/evento/e1/2026-12-05'])(
    'is not on the roll call %s, which asks nothing about the chat',
    async (path) => {
      const api = fakeChatApi(CAIO);
      mockSession(chatStaff);
      server.use(
        http.all('*/api/{assignments,events}/*', () => HttpResponse.json({}, { status: 404 })),
      );
      renderRoutesAsInProduction(path);
      expect(await screen.findAllByRole('navigation')).not.toHaveLength(0);
      expect(screen.queryByRole('button', { name: /^Conversas/ })).not.toBeInTheDocument();
      expect(api.calls).toEqual([]);
    },
  );
});

describe('Chat button: the count', () => {
  it.each([
    [0, 'Conversas', null],
    [1, 'Conversas, 1 não lida', '1'],
    [12, 'Conversas, 12 não lidas', '12'],
    [140, 'Conversas, mais de 99 não lidas', '99+'],
  ])('says %i unread in its name', async (unread, name, shown) => {
    fakeChatApi(CAIO).add(MARIA_ATHLETE, [], { unread });
    mockSession(chatStaff);
    renderRoutesAsInProduction(PAGE);
    const button = await screen.findByRole('button', { name });
    if (shown) expect(within(button).getByText(shown)).toBeVisible();
    else expect(button).toHaveTextContent('');
  });
});

describe('Chat panel from md', () => {
  it('floats on the raised surface and its button has a hover of its own, in every theme', async () => {
    stubWide();
    fakeChatApi(MARIA).add(MARIA_ATHLETE, [message()]);
    await openChat(mariaUser);
    expect(chat()).toHaveClass('bg-background', 'md:surface-raised');
    expect(await launcher()).toHaveClass('bg-primary', 'hover:bg-primary-hover');
  });

  it('opens over the page without blocking it, and Escape gives the focus back', async () => {
    stubWide();
    fakeChatApi(MARIA).add(MARIA_ATHLETE, [message()]);
    const { events } = await openChat(mariaUser);
    const button = await launcher();
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(chat()).not.toHaveAttribute('aria-modal');
    await waitFor(async () => expect(await field()).toHaveFocus());

    await events.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('stays open, with the text being written, while the person goes to another page', async () => {
    stubWide();
    fakeChatApi(MARIA).add(MARIA_ATHLETE, [message()]);
    const { router, events } = await openChat(mariaUser);
    await events.type(await field(), 'Já estou');
    await act(() => router.navigate('/mural'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Mural' })).toBeVisible();
    expect(await field()).toHaveValue('Já estou');
  });

  it('goes away on the roll call and is back, with the text, on the next page', async () => {
    stubWide();
    fakeChatApi(MARIA).add(MARIA_ATHLETE, [message()]);
    const { router, events } = await openChat(mariaUser);
    await events.type(await field(), 'Já estou');
    server.use(http.all('*/api/assignments/*', () => HttpResponse.json({}, { status: 404 })));
    await act(() => router.navigate('/chamada/00000000-0000-4000-8000-000000000001'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /^Conversas/ })).not.toBeInTheDocument();
    await act(() => router.navigate(PAGE));
    expect(await field()).toHaveValue('Já estou');
  });

  it('leaves Escape to a dialog of the page that is on top', async () => {
    stubWide();
    fakeChatApi(MARIA).add(MARIA_ATHLETE, [message()]);
    const { events } = await openChat(mariaUser);
    await field();
    const over = document.createElement('div');
    over.setAttribute('aria-modal', 'true');
    document.body.append(over);
    await events.keyboard('{Escape}');
    expect(chat()).toBeVisible();
    over.remove();
  });
});

describe('Chat below md', () => {
  it('takes the whole screen and the back button closes it, on the same page', async () => {
    fakeChatApi(MARIA).add(MARIA_ATHLETE, [message()]);
    const { router } = await openChat(mariaUser);
    expect(chat()).toHaveAttribute('aria-modal', 'true');

    await act(() => router.navigate(-1));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(router.state.location.pathname).toBe(PAGE);
    expect(await launcher()).toHaveFocus();
  });

  it('opens a training in place of the chat: Back returns to the page it was opened on', async () => {
    fakeChatApi(MARIA).add(MARIA_ATHLETE, [assigned()]);
    const { router, events } = await openChat(mariaUser);
    await events.click(await inChat().findByRole('link', { name: /Tiros de 100 m/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(router.state.location.pathname).toBe(`/minha-area/${MARIA_ATHLETE.id}`);
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe(PAGE);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes with its button and leaves no extra step in the history', async () => {
    fakeChatApi(MARIA).add(MARIA_ATHLETE, [message()]);
    mockSession(mariaUser);
    const { router } = renderRoutesAsInProduction('/mural');
    await screen.findByRole('heading', { level: 1, name: 'Mural' });
    await act(() => router.navigate(PAGE));
    const events = userEvent.setup();
    await events.click(await launcher());
    await events.click(inChat().getByRole('button', { name: 'Fechar conversas' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await act(() => router.navigate(-1));
    expect(await screen.findByRole('heading', { level: 1, name: 'Mural' })).toBeVisible();
  });

  it('keeps the address and its state free of names and messages', async () => {
    fakeChatApi(MARIA).add(MARIA_ATHLETE, [message()]);
    const { router, events } = await openChat(mariaUser);
    await events.type(await field(), 'segredo');
    const { pathname, search, hash } = router.state.location;
    expect({ pathname, search, hash }).toEqual({ pathname: PAGE, search: '', hash: '' });
    expect(router.state.location.state).toEqual({ chatOpen: true });
  });
});

describe('Several athletes', () => {
  it('lets a guardian of two athletes pick one and come back', async () => {
    const api = fakeChatApi({ userId: 'user-family', name: 'Joana Souza' });
    api.add(MARIA_ATHLETE, [message({ body: 'Treino amanhã' })]);
    api.add(PEDRO_ATHLETE);
    const { events } = await openChat(derivedUser([maria, pedro]));
    expect(inChat().queryByRole('searchbox')).not.toBeInTheDocument();
    await events.click(await inChat().findByRole('button', { name: /Maria Souza/ }));
    expect(await inChat().findByText('Treino amanhã')).toBeVisible();
    await events.click(inChat().getByRole('button', { name: 'Voltar para as conversas' }));
    expect(await inChat().findByRole('button', { name: /Pedro Souza Lima/ })).toBeVisible();
  });

  it('takes a guardian of one athlete straight to the conversation', async () => {
    fakeChatApi(MARIA).add(PEDRO_ATHLETE, [message({ body: 'Oi, Pedro' })]);
    await openChat(derivedUser([pedro]));
    expect(await inChat().findByText('Oi, Pedro')).toBeVisible();
    expect(
      inChat().queryByRole('button', { name: 'Voltar para as conversas' }),
    ).not.toBeInTheDocument();
  });
});
