import type { CurrentUser, PostListItem } from '@escolinha/api-client';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EVENT_ID,
  PARTICIPATION_ID,
  athleteNotices,
  mockNotices,
  noticeEvent,
} from '@/features/my-area/agenda-fixtures';
import {
  MARIA_ID,
  derivedUser,
  maria,
  mockAthletes,
  pedro,
  staffUser,
} from '@/features/my-area/test-fixtures';
import { useFixedWeek } from '@/features/trainings/assignment-fixtures';
import { coachUser, mockSession } from '@/test/api-mocks';
import { anyGreeting } from '@/test/greeting';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { http, HttpResponse } from 'msw';

useFixedWeek();

beforeEach(() => {
  localStorage.clear();
  mockAthletes([maria, pedro]);
  server.use(http.get('*/api/posts/highlights', () => HttpResponse.json({ items: [] })));
  server.use(
    http.get('*/api/inventory/summary', () =>
      HttpResponse.json({ lowStockCount: 0, openLoansCount: 0 }),
    ),
  );
});

const todayEvent = noticeEvent({
  title: 'Festa',
  startsAt: '2026-12-02T21:00:00.000Z',
  endsAt: '2026-12-02T23:00:00.000Z',
});
const withToday = () => [
  athleteNotices({
    today: [{ participationId: PARTICIPATION_ID, rsvp: 'yes', event: todayEvent }],
  }),
];

const card = () => screen.findByRole('region', { name: 'Hoje' });

describe('Início, card "Hoje"', () => {
  it('shows a family the events of today, with the way to their area', async () => {
    mockSession(derivedUser([maria]));
    mockNotices(withToday);
    const { router } = renderRoutes('/');

    const today = await card();
    const link = within(today).getByRole('link', { name: /Festa/ });
    expect(link).toHaveAttribute('href', `/eventos/${EVENT_ID}`);
    expect(link).toHaveTextContent('18:00 às 20:00');
    expect(link).toHaveTextContent('Maria Souza');
    expect(screen.getByRole('link', { name: 'Ir para Minha área' })).toHaveAttribute(
      'href',
      `/minha-area/${MARIA_ID}`,
    );
    expect(router.state.location.pathname).toBe('/');
  });

  it('still sends a family with nothing today to their area', async () => {
    mockSession(derivedUser([maria]));
    mockNotices(() => [athleteNotices()]);
    const { router } = renderRoutes('/');
    await screen.findByRole('heading', { name: 'Maria Souza' });
    expect(router.state.location.pathname).toBe(`/minha-area/${MARIA_ID}`);
  });

  it('shows the card to staff who also have an athlete', async () => {
    mockSession(staffUser([maria]));
    mockNotices(withToday);
    renderRoutes('/');
    expect(await card()).toHaveTextContent('Festa');
    expect(screen.getByRole('heading', { level: 1, name: anyGreeting })).toBeVisible();
  });
});

const managementUser: CurrentUser = {
  id: 'user-management',
  personId: 'person-management',
  fullName: 'Marina Gestão',
  email: 'marina@example.com',
  roles: ['management'],
  derived: { athleteIds: [], guardianOfAthleteIds: [] },
};

const adminUser: CurrentUser = {
  id: 'user-admin',
  personId: 'person-admin',
  fullName: 'Ana Admin',
  email: 'ana@example.com',
  roles: ['admin'],
  derived: { athleteIds: [], guardianOfAthleteIds: [] },
};

function makeHighlight(overrides: Partial<PostListItem> = {}): PostListItem {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    type: 'notice',
    title: 'Treino de sábado antecipado',
    body: 'O treino começa às **08:00** na pista principal.',
    author: { userId: 'user-management', name: 'Marina Gestão' },
    important: true,
    pinnedAt: '2026-12-01T12:00:00.000Z',
    isPublic: false,
    commentsOpen: true,
    editedAt: null,
    createdAt: '2026-12-01T12:00:00.000Z',
    firstImage: null,
    likeCount: 2,
    liked: false,
    commentCount: 1,
    pollOpen: null,
    ...overrides,
  };
}

describe('Início, card "Avisos em destaque"', () => {
  it('shows up to 3 highlights with title, marks, plain-text excerpt, and links to the post and Mural', async () => {
    mockSession(coachUser);
    server.use(
      http.get('*/api/posts/highlights', () =>
        HttpResponse.json({
          items: [
            makeHighlight({
              id: '11111111-1111-4111-8111-111111111111',
              type: 'notice',
              title: 'Treino de sábado antecipado',
              body: 'O treino começa às **08:00** na pista principal.',
              pinnedAt: '2026-12-01T12:00:00.000Z',
              important: true,
            }),
            makeHighlight({
              id: '22222222-2222-4222-8222-222222222222',
              type: 'achievement',
              title: 'Ouro nos 100 metros',
              body: 'Parabéns à equipe pelo resultado.',
              pinnedAt: null,
              important: true,
            }),
            makeHighlight({
              id: '33333333-3333-4333-8333-333333333333',
              type: 'news',
              title: 'Uniformes novos disponíveis',
              body: 'Retirada na secretaria.',
              pinnedAt: null,
              important: false,
            }),
          ],
        }),
      ),
    );

    renderRoutes('/');

    const highlights = await screen.findByRole('region', { name: 'Avisos em destaque' });
    expect(
      await within(highlights).findByRole('link', { name: 'Ver todo o mural' }),
    ).toHaveAttribute('href', '/mural');

    const firstLink = within(highlights).getByRole('link', {
      name: /Treino de sábado antecipado/,
    });
    expect(firstLink).toHaveAttribute('href', '/mural/11111111-1111-4111-8111-111111111111');
    expect(firstLink).toHaveTextContent('Fixado');
    expect(firstLink).toHaveTextContent('Importante');
    expect(firstLink).toHaveTextContent('Aviso');
    expect(firstLink).toHaveTextContent('O treino começa às 08:00 na pista principal.');
    expect(firstLink).not.toHaveTextContent('**08:00**');

    const secondLink = within(highlights).getByRole('link', { name: /Ouro nos 100 metros/ });
    expect(secondLink).toHaveAttribute('href', '/mural/22222222-2222-4222-8222-222222222222');
    expect(secondLink).toHaveTextContent('Conquista');
    expect(secondLink).toHaveTextContent('Importante');

    const thirdLink = within(highlights).getByRole('link', {
      name: /Uniformes novos disponíveis/,
    });
    expect(thirdLink).toHaveAttribute('href', '/mural/33333333-3333-4333-8333-333333333333');
    expect(thirdLink).toHaveTextContent('Notícia');
  });

  it('hides the card completely when there are no highlights', async () => {
    mockSession(coachUser);
    server.use(http.get('*/api/posts/highlights', () => HttpResponse.json({ items: [] })));

    renderRoutes('/');

    await screen.findByRole('heading', { level: 1, name: anyGreeting });
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Avisos em destaque' })).toBeNull();
    });
  });

  it('shows loading state and retries on error', async () => {
    const user = userEvent.setup();
    mockSession(coachUser);

    let attempts = 0;
    let releaseFirst: (() => void) | null = null;
    const firstPending = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    server.use(
      http.get('*/api/posts/highlights', async () => {
        attempts += 1;
        if (attempts === 1) {
          await firstPending;
          return HttpResponse.json(
            { error: { code: 'internal_error', message: 'boom' } },
            { status: 500 },
          );
        }
        return HttpResponse.json({ items: [makeHighlight()] });
      }),
    );

    renderRoutes('/');

    const region = await screen.findByRole('region', { name: 'Avisos em destaque' });
    expect(within(region).getByText('Carregando…')).toBeVisible();

    releaseFirst!();

    expect(
      await within(region).findByText('Não foi possível carregar os avisos em destaque.'),
    ).toBeVisible();

    await user.click(within(region).getByRole('button', { name: 'Tentar novamente' }));

    expect(
      await within(region).findByRole('link', { name: /Treino de sábado antecipado/ }),
    ).toBeVisible();
  });
});

describe('Início, card "Estoque baixo"', () => {
  it('shows "Estoque baixo: N" linking to /estoque?aba=baixo for management when count > 0', async () => {
    mockSession(managementUser);
    server.use(
      http.get('*/api/posts/highlights', () => HttpResponse.json({ items: [] })),
      http.get('*/api/inventory/summary', () =>
        HttpResponse.json({ lowStockCount: 3, openLoansCount: 1 }),
      ),
    );

    renderRoutes('/');

    const stockCard = await screen.findByRole('region', { name: 'Estoque baixo: 3' });
    expect(within(stockCard).getByText('3 tamanhos estão abaixo do mínimo.')).toBeVisible();
    expect(within(stockCard).getByRole('link', { name: 'Ver estoque baixo' })).toHaveAttribute(
      'href',
      '/estoque?aba=baixo',
    );
  });

  it('shows "Estoque baixo: 1" for admin with singular copy', async () => {
    mockSession(adminUser);
    server.use(
      http.get('*/api/posts/highlights', () => HttpResponse.json({ items: [] })),
      http.get('*/api/inventory/summary', () =>
        HttpResponse.json({ lowStockCount: 1, openLoansCount: 0 }),
      ),
    );

    renderRoutes('/');

    const stockCard = await screen.findByRole('region', { name: 'Estoque baixo: 1' });
    expect(within(stockCard).getByText('1 tamanho está abaixo do mínimo.')).toBeVisible();
  });

  it('hides the card when lowStockCount is 0', async () => {
    mockSession(managementUser);
    server.use(
      http.get('*/api/posts/highlights', () => HttpResponse.json({ items: [] })),
      http.get('*/api/inventory/summary', () =>
        HttpResponse.json({ lowStockCount: 0, openLoansCount: 2 }),
      ),
    );

    renderRoutes('/');

    await screen.findByRole('heading', { level: 1, name: anyGreeting });
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /Estoque baixo/ })).toBeNull();
    });
  });

  it('shows loading state, error state, and retries when the inventory summary fails', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);

    let attempts = 0;
    let releaseFirst: (() => void) | null = null;
    const firstPending = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    server.use(
      http.get('*/api/posts/highlights', () => HttpResponse.json({ items: [] })),
      http.get('*/api/inventory/summary', async () => {
        attempts += 1;
        if (attempts === 1) {
          await firstPending;
          return HttpResponse.json(
            { error: { code: 'internal_error', message: 'boom' } },
            { status: 500 },
          );
        }
        return HttpResponse.json({ lowStockCount: 2, openLoansCount: 0 });
      }),
    );

    renderRoutes('/');

    const region = await screen.findByRole('region', { name: 'Estoque baixo' });
    expect(within(region).getByText('Carregando…')).toBeVisible();

    releaseFirst!();

    expect(
      await within(region).findByText('Não foi possível carregar o resumo do estoque.'),
    ).toBeVisible();

    await user.click(within(region).getByRole('button', { name: 'Tentar novamente' }));

    expect(await screen.findByRole('region', { name: 'Estoque baixo: 2' })).toBeVisible();
  });

  it('never requests /api/inventory/summary for a coach', async () => {
    mockSession(coachUser);

    let summaryCalls = 0;
    server.use(
      http.get('*/api/posts/highlights', () => HttpResponse.json({ items: [] })),
      http.get('*/api/inventory/summary', () => {
        summaryCalls += 1;
        return HttpResponse.json({ lowStockCount: 5, openLoansCount: 0 });
      }),
    );

    renderRoutes('/');

    await screen.findByRole('heading', { level: 1, name: anyGreeting });
    expect(screen.queryByRole('region', { name: /Estoque baixo/ })).toBeNull();
    expect(summaryCalls).toBe(0);
  });

  it('never requests /api/inventory/summary for a family user on Início', async () => {
    mockSession(derivedUser([maria]));
    mockNotices(withToday);

    let summaryCalls = 0;
    server.use(
      http.get('*/api/inventory/summary', () => {
        summaryCalls += 1;
        return HttpResponse.json({ lowStockCount: 5, openLoansCount: 0 });
      }),
    );

    renderRoutes('/');

    expect(await card()).toHaveTextContent('Festa');
    expect(screen.queryByRole('region', { name: /Estoque baixo/ })).toBeNull();
    expect(summaryCalls).toBe(0);
  });
});

const shortcuts = () => screen.findByRole('navigation', { name: 'Atalhos' });

const tileNames = async () =>
  within(await shortcuts())
    .getAllByRole('link')
    .map((link) => link.getAttribute('href'));

/** The side menu without "Início", which is what the tiles must repeat. */
const menuHrefs = () => {
  const [side] = screen.getAllByRole('navigation', { name: 'Navegação principal' });
  return within(side!)
    .getAllByRole('link')
    .map((link) => link.getAttribute('href'))
    .filter((href) => href !== '/');
};

describe('Início, "Recentes"', () => {
  const recents = () => screen.queryByRole('navigation', { name: 'Recentes' });
  const recentHrefs = () =>
    within(recents()!)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));

  it('is hidden until two areas were visited, then lists them above the shortcuts', async () => {
    mockSession(coachUser);
    const { router } = renderRoutes('/');
    await shortcuts();
    expect(recents()).not.toBeInTheDocument();

    await act(() => router.navigate('/atletas/0b5e8a9e-1111-4111-8111-111111111111?aba=marcas'));
    await act(() => router.navigate('/'));
    await shortcuts();
    expect(recents()).not.toBeInTheDocument();

    await act(() => router.navigate('/mural'));
    await act(() => router.navigate('/'));
    const all = await shortcuts();
    // The area of the profile, without the profile.
    expect(recentHrefs()).toEqual(['/mural', '/atletas']);
    expect(recents()!.compareDocumentPosition(all) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The full list stays whole.
    expect(await tileNames()).toEqual(menuHrefs());
  });

  it('leaves out an area this person cannot open, even when it was saved', async () => {
    mockSession(coachUser);
    localStorage.setItem(
      `escolinha-jp:recent-areas:${coachUser.id}`,
      JSON.stringify(['/usuarios', '/mural', '/atletas']),
    );
    renderRoutes('/');
    await shortcuts();
    expect(recentHrefs()).toEqual(['/mural', '/atletas']);
  });

  it('does not show what someone else visited on this device', async () => {
    mockSession(coachUser);
    localStorage.setItem(
      'escolinha-jp:recent-areas:user-someone-else',
      JSON.stringify(['/mural', '/atletas']),
    );
    renderRoutes('/');
    await shortcuts();
    expect(recents()).not.toBeInTheDocument();
  });
});

describe('Início, welcome', () => {
  const greeting = () => screen.findByRole('heading', { level: 1, name: anyGreeting });

  it('greets the person by their first name, with no full stop', async () => {
    mockSession(adminUser);
    renderRoutes('/');
    expect(await greeting()).toHaveTextContent(/, Ana\??$/);
  });

  it('greets a person without a name too', async () => {
    mockSession({ ...adminUser, fullName: '   ' });
    renderRoutes('/');
    expect(await greeting()).toHaveTextContent(/^[^,.]+$/);
  });

  it('keeps the same greeting for the whole visit, back from another screen included', async () => {
    mockSession({ ...adminUser, id: 'user-one-visit' });
    // Every call says something else: a second draw would be seen.
    let draw = 0;
    const random = vi.spyOn(Math, 'random').mockImplementation(() => (draw += 0.13) % 1);
    const { router } = renderRoutes('/');
    const first = (await greeting()).textContent;
    for (let i = 0; i < 3; i++) {
      await act(() => router.navigate('/minha-conta'));
      await screen.findByRole('heading', { level: 1, name: 'Minha conta' });
      await act(() => router.navigate('/'));
      expect((await greeting()).textContent).toBe(first);
    }
    random.mockRestore();
  });

  it('has no system status card and no enrollment link', async () => {
    mockSession(adminUser);
    renderRoutes('/');
    await shortcuts();
    expect(screen.queryByText('Estado do sistema')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copiar link de inscrição' })).toBeNull();
  });
});

describe('Início, shortcuts', () => {
  it.each([
    [
      'admin',
      adminUser,
      [
        '/inscricoes',
        '/atletas',
        '/documentos',
        '/treinos',
        '/semana',
        '/grupos',
        '/frequencia',
        '/eventos',
        '/mural',
        '/estoque',
        '/site',
        '/usuarios',
        '/auditoria',
        '/configuracoes',
      ],
    ],
    [
      'gestão',
      managementUser,
      [
        '/inscricoes',
        '/atletas',
        '/documentos',
        '/treinos',
        '/semana',
        '/grupos',
        '/frequencia',
        '/eventos',
        '/mural',
        '/estoque',
        '/site',
        '/configuracoes',
      ],
    ],
    [
      'coach',
      coachUser,
      ['/atletas', '/treinos', '/semana', '/grupos', '/frequencia', '/eventos', '/mural'],
    ],
  ])('lists exactly the areas of the side menu for %s', async (_role, user, expected) => {
    mockSession(user);
    renderRoutes('/');
    expect(await tileNames()).toEqual(expected);
    expect(menuHrefs()).toEqual(expected);
  });

  it.each([
    ['guardian', pedro],
    ['athlete', maria],
  ])('lists the areas of a %s, who stays here on a day with events', async (_role, entry) => {
    mockSession(derivedUser([entry]));
    mockNotices(() => [
      athleteNotices({
        athleteId: entry.athleteId,
        name: entry.fullName,
        today: [{ participationId: PARTICIPATION_ID, rsvp: 'yes', event: todayEvent }],
      }),
    ]);
    renderRoutes('/');
    expect(await tileNames()).toEqual(menuHrefs());
    expect(await tileNames()).toContain('/mural');
    expect(await tileNames()).not.toContain('/');
    expect(await tileNames()).not.toContain('/usuarios');
  });

  it('makes each tile one link named by the area and described by one line', async () => {
    mockSession(coachUser);
    renderRoutes('/');
    const link = within(await shortcuts()).getByRole('link', { name: 'Atletas' });
    expect(link).toHaveAccessibleDescription('Fichas e dados dos atletas.');
    expect(link).toHaveClass('cursor-pointer', 'min-h-16');
    expect(link.querySelector('svg')).toHaveClass('lucide-medal');
  });

  it('shows the menu counters on the tiles without asking for them again', async () => {
    let newsCalls = 0;
    let unreadCalls = 0;
    mockSession(coachUser);
    server.use(
      http.get('*/api/assignments/news', () => {
        newsCalls += 1;
        return HttpResponse.json({
          from: '2026-11-18',
          to: '2026-12-09',
          unreadComments: 2,
          total: 2,
          firstNewsDate: '2026-11-25',
          firstNewsWeek: '2026-W48',
        });
      }),
      http.get('*/api/posts/unread-count', () => {
        unreadCalls += 1;
        return HttpResponse.json({ count: 1 });
      }),
    );
    renderRoutes('/');

    const nav = await shortcuts();
    expect(
      await within(nav).findByRole('link', { name: 'Minha semana 2 comentários novos' }),
    ).toHaveAttribute('href', '/semana?week=2026-W48');
    expect(await within(nav).findByRole('link', { name: 'Mural 1 publicação nova' })).toBeVisible();
    expect(newsCalls).toBe(1);
    expect(unreadCalls).toBe(1);
  });
});
