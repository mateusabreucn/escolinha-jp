import type { CurrentUser, PostListItem, PostListResponse } from '@escolinha/api-client';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { anyGreeting } from '@/test/greeting';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';

const managementUser: CurrentUser = {
  id: 'user-management',
  personId: 'person-management',
  fullName: 'Marina Gestão',
  email: 'marina@example.com',
  roles: ['management'],
  derived: { athleteIds: [], guardianOfAthleteIds: [] },
};

const guardianUser: CurrentUser = {
  id: 'user-guardian',
  personId: 'person-guardian',
  fullName: 'Paula Responsável',
  email: 'paula@example.com',
  roles: [],
  derived: { athleteIds: [], guardianOfAthleteIds: ['athlete-1'] },
};

const athleteUser: CurrentUser = {
  id: 'user-athlete',
  personId: 'person-athlete',
  fullName: 'Lucas Atleta',
  email: 'lucas@example.com',
  roles: [],
  derived: { athleteIds: ['athlete-1'], guardianOfAthleteIds: [] },
};

// Fixed "now": Thursday 2026-12-10 12:00 in Rio Verde (UTC-3 → 15:00Z).
const FIXED_NOW = new Date('2026-12-10T15:00:00.000Z');

function makePost(overrides: Partial<PostListItem> = {}): PostListItem {
  return {
    id: 'post-1',
    type: 'notice',
    title: 'Treino de sábado confirmado',
    body: 'Compareçam com **uniforme completo** e garrafa de água.',
    author: { userId: 'user-management', name: 'Marina Gestão' },
    important: false,
    pinnedAt: null,
    isPublic: false,
    commentsOpen: true,
    editedAt: null,
    createdAt: '2026-12-10T13:00:00.000Z',
    firstImage: null,
    likeCount: 3,
    liked: false,
    commentCount: 2,
    pollOpen: null,
    ...overrides,
  };
}

function mockFeed(response: Partial<PostListResponse> = {}) {
  const urls: URL[] = [];
  server.use(
    http.get('*/api/posts', ({ request }) => {
      urls.push(new URL(request.url));
      return HttpResponse.json({
        items: [],
        nextCursor: null,
        seenAt: '2026-12-01T12:00:00.000Z',
        ...response,
      });
    }),
  );
  return urls;
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(FIXED_NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('/mural', () => {
  it('shows loading and then the empty state', async () => {
    mockSession(guardianUser);
    mockFeed({ items: [], nextCursor: null });

    renderRoutes('/mural');
    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');
    expect(await screen.findByText('Nenhum aviso por enquanto.')).toBeVisible();
    expect(screen.queryByText('Você já viu tudo')).toBeNull();
  });

  it('shows an error state and retries when requested', async () => {
    mockSession(guardianUser);
    server.use(
      http.get('*/api/posts', () =>
        HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
      ),
    );

    renderRoutes('/mural');
    expect(await screen.findByText('Não foi possível carregar o mural.')).toBeVisible();
    expect(screen.queryByText('boom')).toBeNull();

    mockFeed({ items: [makePost()] });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(
      await screen.findByRole('listitem', { name: 'Treino de sábado confirmado' }),
    ).toBeVisible();
  });

  it('groups pinned posts under "Fixados" and others under Rio Verde period headings', async () => {
    mockSession(guardianUser);
    mockFeed({
      seenAt: '2026-12-10T14:00:00.000Z',
      items: [
        makePost({
          id: 'post-pinned',
          title: 'Regulamento 2026',
          pinnedAt: '2026-12-01T12:00:00.000Z',
          createdAt: '2026-11-15T12:00:00.000Z',
        }),
        makePost({
          id: 'post-today',
          title: 'Aviso de hoje',
          createdAt: '2026-12-10T12:30:00.000Z', // 09:30 Rio Verde (today)
        }),
        makePost({
          id: 'post-week-midnight',
          title: 'Aviso de ontem à noite',
          // 2026-12-10T02:30:00Z is 2026-12-09 23:30 in Rio Verde → "Esta semana", not "Hoje"
          createdAt: '2026-12-10T02:30:00.000Z',
        }),
        makePost({
          id: 'post-month',
          title: 'Aviso do início do mês',
          createdAt: '2026-12-02T15:00:00.000Z', // previous ISO week, same month
        }),
        makePost({
          id: 'post-older',
          title: 'Aviso de novembro',
          createdAt: '2026-11-20T15:00:00.000Z',
        }),
      ],
    });

    renderRoutes('/mural');

    const pinnedList = await screen.findByRole('list', { name: 'Fixados' });
    expect(within(pinnedList).getByRole('listitem', { name: 'Regulamento 2026' })).toBeVisible();

    const todayList = screen.getByRole('list', { name: 'Hoje' });
    expect(within(todayList).getByRole('listitem', { name: 'Aviso de hoje' })).toBeVisible();

    const weekList = screen.getByRole('list', { name: 'Esta semana' });
    expect(
      within(weekList).getByRole('listitem', { name: 'Aviso de ontem à noite' }),
    ).toBeVisible();

    const monthList = screen.getByRole('list', { name: 'Este mês' });
    expect(
      within(monthList).getByRole('listitem', { name: 'Aviso do início do mês' }),
    ).toBeVisible();

    const olderList = screen.getByRole('list', { name: 'Mais antigos' });
    expect(within(olderList).getByRole('listitem', { name: 'Aviso de novembro' })).toBeVisible();

    // Verify heading order: Fixados → Hoje → Esta semana → Este mês → Mais antigos
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Fixados', 'Hoje', 'Esta semana', 'Este mês', 'Mais antigos']);
  });

  it('marks "Novo" only on posts after seenAt (excluding own posts) and keeps marks during the visit', async () => {
    mockSession(coachUser);
    let seenCalls = 0;
    server.use(
      http.post('*/api/posts/seen', () => {
        seenCalls += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );

    mockFeed({
      seenAt: '2026-12-10T10:00:00.000Z',
      items: [
        makePost({
          id: 'post-new',
          title: 'Post novo da gestão',
          author: { userId: 'user-management', name: 'Marina Gestão' },
          createdAt: '2026-12-10T12:00:00.000Z',
        }),
        makePost({
          id: 'post-own',
          title: 'Meu próprio post',
          author: { userId: coachUser.id, name: coachUser.fullName },
          createdAt: '2026-12-10T12:30:00.000Z',
        }),
        makePost({
          id: 'post-old',
          title: 'Post antigo já visto',
          author: { userId: 'user-management', name: 'Marina Gestão' },
          createdAt: '2026-12-10T09:00:00.000Z',
        }),
      ],
    });

    renderRoutes('/mural');

    const newCard = await screen.findByRole('listitem', { name: 'Post novo da gestão' });
    const ownCard = screen.getByRole('listitem', { name: 'Meu próprio post' });
    const oldCard = screen.getByRole('listitem', { name: 'Post antigo já visto' });

    await waitFor(() => expect(seenCalls).toBe(1));

    // "Novo" stays during the current visit even after POST /posts/seen completed
    expect(within(newCard).getByText('Novo')).toBeVisible();
    expect(within(ownCard).queryByText('Novo')).toBeNull();
    expect(within(oldCard).queryByText('Novo')).toBeNull();
  });

  it('marks posts from the last 14 days as "Novo" when seenAt is null', async () => {
    mockSession(guardianUser);
    mockFeed({
      seenAt: null,
      items: [
        makePost({
          id: 'post-recent',
          title: 'Post recente',
          createdAt: '2026-12-01T15:00:00.000Z', // 9 days ago
        }),
        makePost({
          id: 'post-stale',
          title: 'Post de mais de 14 dias',
          createdAt: '2026-11-20T15:00:00.000Z', // 20 days ago
        }),
      ],
    });

    renderRoutes('/mural');

    const recentCard = await screen.findByRole('listitem', { name: 'Post recente' });
    const staleCard = screen.getByRole('listitem', { name: 'Post de mais de 14 dias' });
    expect(within(recentCard).getByText('Novo')).toBeVisible();
    expect(within(staleCard).queryByText('Novo')).toBeNull();
  });

  it('clears "Novo" marks on a second visit in the same query client', async () => {
    mockSession(guardianUser);
    let serverSeenAt = '2026-12-10T10:00:00.000Z';
    let seenCalls = 0;

    server.use(
      http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
      http.get('*/api/posts', () =>
        HttpResponse.json({
          items: [
            makePost({
              id: 'post-visit',
              title: 'Aviso da semana',
              createdAt: '2026-12-10T12:00:00.000Z',
            }),
          ],
          nextCursor: null,
          seenAt: serverSeenAt,
        }),
      ),
      http.post('*/api/posts/seen', () => {
        seenCalls += 1;
        serverSeenAt = '2026-12-10T15:00:00.000Z';
        return new HttpResponse(null, { status: 204 });
      }),
    );

    const user = userEvent.setup();
    renderRoutes('/mural');

    // First visit: post is newer than initial seenAt → shows "Novo" and marks seen.
    const firstVisitCard = await screen.findByRole('listitem', { name: 'Aviso da semana' });
    expect(within(firstVisitCard).getByText('Novo')).toBeVisible();
    await waitFor(() => expect(seenCalls).toBe(1));

    // Leave /mural to "Início" and come back within the same QueryClient.
    const homeLinks = screen.getAllByRole('link', { name: 'Início' });
    await user.click(homeLinks[0]!);
    await screen.findByRole('heading', { level: 1, name: anyGreeting });

    const muralLinks = screen.getAllByRole('link', { name: 'Mural' });
    await user.click(muralLinks[0]!);

    await waitFor(() => expect(seenCalls).toBe(2));
    const secondVisitCard = await screen.findByRole('listitem', { name: 'Aviso da semana' });
    expect(within(secondVisitCard).queryByText('Novo')).toBeNull();
  });

  it('keeps "Novo" marks during the same visit when a later response returns a newer seenAt', async () => {
    mockSession(guardianUser);
    let serverSeenAt = '2026-12-10T10:00:00.000Z';
    let seenCalls = 0;

    server.use(
      http.get('*/api/posts', () =>
        HttpResponse.json({
          items: [
            makePost({
              id: 'post-stay-new',
              type: 'notice',
              title: 'Aviso recém publicado',
              createdAt: '2026-12-10T12:00:00.000Z',
            }),
          ],
          nextCursor: null,
          seenAt: serverSeenAt,
        }),
      ),
      http.post('*/api/posts/seen', () => {
        seenCalls += 1;
        serverSeenAt = '2026-12-10T15:00:00.000Z';
        return new HttpResponse(null, { status: 204 });
      }),
    );

    const user = userEvent.setup();
    renderRoutes('/mural');

    const initialCard = await screen.findByRole('listitem', { name: 'Aviso recém publicado' });
    expect(within(initialCard).getByText('Novo')).toBeVisible();
    await waitFor(() => expect(seenCalls).toBe(1));

    // Switch type filter → new GET /api/posts?type=notice returns the updated serverSeenAt.
    await user.click(screen.getByRole('button', { name: 'Aviso' }));

    const filteredCard = await screen.findByRole('listitem', { name: 'Aviso recém publicado' });
    expect(within(filteredCard).getByText('Novo')).toBeVisible();
  });

  it('shows "editado" indicator on an edited post and omits it on unedited posts', async () => {
    mockSession(guardianUser);
    mockFeed({
      seenAt: '2026-12-10T14:00:00.000Z',
      items: [
        makePost({
          id: 'post-edited',
          title: 'Aviso corrigido',
          editedAt: '2026-12-10T14:30:00.000Z',
        }),
        makePost({
          id: 'post-unedited',
          title: 'Aviso original',
          editedAt: null,
        }),
      ],
    });

    renderRoutes('/mural');

    const editedCard = await screen.findByRole('listitem', { name: 'Aviso corrigido' });
    const uneditedCard = screen.getByRole('listitem', { name: 'Aviso original' });
    expect(within(editedCard).getByText(/· editado$/)).toBeVisible();
    expect(within(uneditedCard).queryByText(/editado/)).toBeNull();
  });

  it('truncates long post bodies with an ellipsis in the card excerpt', async () => {
    mockSession(guardianUser);
    const longBody = `${'Treino de resistência na pista principal para todas as categorias. '.repeat(6)}FIM_NAO_VISIVEL`;
    mockFeed({
      seenAt: '2026-12-10T14:00:00.000Z',
      items: [
        makePost({
          id: 'post-long',
          title: 'Comunicado longo',
          body: longBody,
        }),
      ],
    });

    renderRoutes('/mural');

    const card = await screen.findByRole('listitem', { name: 'Comunicado longo' });
    expect(within(card).getByText(/…$/)).toBeVisible();
    expect(within(card).queryByText(/FIM_NAO_VISIVEL/)).toBeNull();
  });

  it('shows a retryable error when "Carregar mais" fails while keeping loaded posts', async () => {
    mockSession(guardianUser);
    let page2Attempts = 0;

    server.use(
      http.get('*/api/posts', ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        if (!cursor) {
          return HttpResponse.json({
            items: [makePost({ id: 'post-p1', title: 'Aviso da página 1' })],
            nextCursor: 'cursor-2',
            seenAt: '2026-12-10T14:00:00.000Z',
          });
        }
        page2Attempts += 1;
        if (page2Attempts === 1) {
          return HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 });
        }
        return HttpResponse.json({
          items: [
            makePost({
              id: 'post-p2',
              title: 'Aviso da página 2',
              createdAt: '2026-11-20T12:00:00.000Z',
            }),
          ],
          nextCursor: null,
          seenAt: '2026-12-10T14:00:00.000Z',
        });
      }),
    );

    const user = userEvent.setup();
    renderRoutes('/mural');

    expect(await screen.findByRole('listitem', { name: 'Aviso da página 1' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));

    expect(await screen.findByText('Não foi possível carregar o mural.')).toBeVisible();
    expect(screen.getByRole('listitem', { name: 'Aviso da página 1' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('listitem', { name: 'Aviso da página 2' })).toBeVisible();
    expect(screen.getByText('Você já viu tudo')).toBeVisible();
  });

  it('shows "Você já viu tudo" only when the last page is loaded and supports cursor pagination', async () => {
    mockSession(guardianUser);
    const cursors: Array<string | null> = [];
    server.use(
      http.get('*/api/posts', ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        cursors.push(cursor);
        if (!cursor) {
          return HttpResponse.json({
            items: [makePost({ id: 'post-1', title: 'Primeiro aviso' })],
            nextCursor: 'cursor-page-2',
            seenAt: '2026-12-10T14:00:00.000Z',
          });
        }
        return HttpResponse.json({
          items: [
            makePost({
              id: 'post-2',
              title: 'Segundo aviso',
              createdAt: '2026-11-20T12:00:00.000Z',
            }),
          ],
          nextCursor: null,
          seenAt: '2026-12-10T14:00:00.000Z',
        });
      }),
    );

    renderRoutes('/mural');

    expect(await screen.findByRole('listitem', { name: 'Primeiro aviso' })).toBeVisible();
    expect(screen.queryByText('Você já viu tudo')).toBeNull();

    const loadMore = screen.getByRole('button', { name: 'Carregar mais' });
    expect(loadMore).toHaveClass('min-h-11');
    await userEvent.setup().click(loadMore);

    expect(await screen.findByRole('listitem', { name: 'Segundo aviso' })).toBeVisible();
    expect(cursors).toEqual([null, 'cursor-page-2']);
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
    expect(screen.getByText('Você já viu tudo')).toBeVisible();
  });

  it('renders full post card details including thumbnail, counts, Importante and Enquete aberta', async () => {
    mockSession(guardianUser);
    mockFeed({
      seenAt: '2026-12-10T14:00:00.000Z',
      items: [
        makePost({
          id: 'post-poll',
          type: 'poll',
          title: 'Horário do treino extra',
          body: 'Escolha o **melhor horário** para o treino.',
          important: true,
          pollOpen: true,
          likeCount: 1,
          commentCount: 4,
          firstImage: { fileId: 'file-img-1', caption: 'Pista de atletismo' },
        }),
      ],
    });

    renderRoutes('/mural');

    const card = await screen.findByRole('listitem', { name: 'Horário do treino extra' });
    expect(within(card).getByText('Importante')).toBeVisible();
    expect(within(card).getByText('Enquete')).toBeVisible();
    expect(within(card).getByText('Enquete aberta')).toBeVisible();
    expect(within(card).getByRole('link', { name: 'Horário do treino extra' })).toHaveAttribute(
      'href',
      '/mural/post-poll',
    );
    expect(within(card).getByText(/Marina Gestão · 10\/12\/2026 10:00/)).toBeVisible();
    expect(within(card).getByText('Escolha o melhor horário para o treino.')).toBeVisible();
    const img = within(card).getByRole('img', { name: 'Pista de atletismo' });
    expect(img).toHaveAttribute('src', '/api/posts/post-poll/images/file-img-1');
    expect(within(card).getByText('1 curtida')).toBeVisible();
    expect(within(card).getByText('4 comentários')).toBeVisible();
  });

  it('filters posts by type', async () => {
    mockSession(guardianUser);
    const urls = mockFeed({ items: [makePost()] });

    renderRoutes('/mural');
    await screen.findByRole('listitem', { name: 'Treino de sábado confirmado' });

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Conquista' }));
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('type')).toBe('achievement'));

    await user.click(screen.getByRole('button', { name: 'Todos' }));
    await waitFor(() => expect(urls.at(-1)?.searchParams.has('type')).toBe(false));
  });

  it.each([
    ['admin', adminUser],
    ['management', managementUser],
    ['coach', coachUser],
  ])('shows "Novo post" for %s', async (_, user) => {
    mockSession(user);
    mockFeed({ items: [] });

    renderRoutes('/mural');
    const button = await screen.findByRole('link', { name: 'Novo post' });
    expect(button).toHaveAttribute('href', '/mural/novo');
  });

  it.each([
    ['guardian', guardianUser],
    ['athlete', athleteUser],
  ])('hides "Novo post" for %s', async (_, user) => {
    mockSession(user);
    mockFeed({ items: [] });

    renderRoutes('/mural');
    await screen.findByText('Nenhum aviso por enquanto.');
    expect(screen.queryByRole('link', { name: 'Novo post' })).toBeNull();
  });

  it('shows unread count badge on Mural and clears it after opening /mural', async () => {
    mockSession(guardianUser);
    let unread = 3;
    server.use(
      http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
      http.get('*/api/posts/unread-count', () => HttpResponse.json({ count: unread })),
      http.post('*/api/posts/seen', () => {
        unread = 0;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    mockFeed({
      items: [makePost()],
      seenAt: '2026-12-09T12:00:00.000Z',
    });

    // Start on "/" so the badge is visible before opening /mural
    renderRoutes('/');
    const muralLinks = await screen.findAllByRole('link', { name: /Mural.*3 publicações novas/ });
    expect(muralLinks.length).toBeGreaterThan(0);

    // Navigate to /mural → POST /api/posts/seen runs and invalidates unread-count
    await userEvent.setup().click(muralLinks[0]!);
    await screen.findByRole('heading', { level: 1, name: 'Mural' });

    await waitFor(() => {
      expect(screen.queryByText('3 publicações novas')).toBeNull();
    });
  });

  it.each([
    ['guardian', guardianUser],
    ['athlete', athleteUser],
    ['management', managementUser],
  ])(
    'shows "Avisos em destaque" at the top of the Mural for %s without the "Ver todo o mural" link',
    async (_, user) => {
      mockSession(user);
      const highlight = makePost({
        id: 'post-highlight-1',
        title: 'Aviso importante para o grupo',
        important: true,
        pinnedAt: null,
      });
      server.use(
        http.get('*/api/posts/highlights', () => HttpResponse.json({ items: [highlight] })),
      );
      mockFeed({ items: [highlight] });

      renderRoutes('/mural');

      const regions = await screen.findAllByRole('region', { name: 'Avisos em destaque' });
      expect(regions).toHaveLength(1);
      const highlights = regions[0]!;
      expect(
        await within(highlights).findByRole('link', { name: /Aviso importante para o grupo/ }),
      ).toHaveAttribute('href', '/mural/post-highlight-1');
      expect(within(highlights).queryByRole('link', { name: 'Ver todo o mural' })).toBeNull();
    },
  );

  it('hides "Avisos em destaque" on the Mural when the API returns no highlights for the caller', async () => {
    mockSession(guardianUser);
    server.use(http.get('*/api/posts/highlights', () => HttpResponse.json({ items: [] })));
    mockFeed({ items: [makePost()] });

    renderRoutes('/mural');

    await screen.findByRole('listitem', { name: 'Treino de sábado confirmado' });
    expect(screen.queryByRole('region', { name: 'Avisos em destaque' })).toBeNull();
  });

  it('matches the 360px mobile list structure snapshot', async () => {
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 360 });
    mockSession(guardianUser);
    mockFeed({
      seenAt: '2026-12-10T10:00:00.000Z',
      items: [
        makePost({
          id: 'post-snap',
          type: 'achievement',
          title: 'Medalha nos 100m',
          body: 'Parabéns pelo **resultado**!',
          important: true,
          createdAt: '2026-12-10T13:00:00.000Z',
        }),
      ],
    });

    renderRoutes('/mural');
    await screen.findByRole('listitem', { name: 'Medalha nos 100m' });
    expect(screen.getByRole('main')).toMatchSnapshot();
  });
});
