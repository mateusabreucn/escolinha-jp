import { getApiAuthMeQueryKey } from '@escolinha/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { setPreferences } from '@/features/preferences/preferences';
import { resetPreferences } from '@/features/preferences/test-device';
import { adminUser, coachUser, errorBody, mockNoSession, mockSession } from '@/test/api-mocks';
import { anyGreeting } from '@/test/greeting';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import { AppShell } from './app-shell';

beforeEach(() => mockSession(adminUser));

function renderShell() {
  return renderShellAt('/');
}

function renderShellAt(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <AppShell>
          <p>conteúdo</p>
        </AppShell>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, queryClient };
}

/** The session answer is in: what the menu hides or shows depends on who signed in. */
async function signedIn(queryClient: QueryClient) {
  await waitFor(() => expect(queryClient.getQueryData(getApiAuthMeQueryKey())).toBeDefined());
}

describe('AppShell', () => {
  it('renders the page content', () => {
    renderShell();
    expect(screen.getByText('conteúdo')).toBeInTheDocument();
  });

  it('links "Início" to "/" in both navigations', () => {
    renderShell();
    const links = screen.getAllByRole('link', { name: 'Início' });
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).toHaveAttribute('href', '/');
  });

  it('keeps touch targets at least 44px tall (min-h-11)', () => {
    renderShell();
    for (const link of screen.getAllByRole('link', { name: 'Início' })) {
      expect(link).toHaveClass('min-h-11');
    }
  });

  describe('header', () => {
    const header = () => screen.getByRole('banner');

    it('shows the shield alone, linking to the home', () => {
      renderShell();
      const home = within(header()).getByRole('link', { name: 'Escolinha JP' });
      expect(home).toHaveAttribute('href', '/');
      const mark = within(home).getByRole('img', { name: 'Escolinha JP' });
      expect(mark).toHaveAttribute('src', '/brand/shield.svg');
      expect(mark).toHaveAttribute('width', '52');
      expect(mark).toHaveAttribute('height', '52');
      // 40 px in the compact 56 px header of phones, 52 px in the 72 px header from md.
      expect(mark).toHaveClass('size-10', 'md:size-13');
      // The brand is the mark: no lettering of ours beside it.
      expect(header()).not.toHaveTextContent('Escolinha JP');
    });

    it('is compact on phones, where it stays at the top, and 72 px tall from md', () => {
      renderShell();
      expect(header()).toHaveClass('min-h-14', 'md:min-h-18', 'justify-between', 'sticky', 'top-0');
    });

    it('does not show the name of the signed-in person', async () => {
      const { queryClient } = renderShell();
      await signedIn(queryClient);
      expect(within(header()).queryByText('Ana Administradora')).not.toBeInTheDocument();
    });

    it('does not ask for the foundation settings: nothing in the header uses the name', async () => {
      let asked = false;
      server.use(
        http.get('*/api/settings/foundation', () => {
          asked = true;
          return HttpResponse.json({ name: 'x', address: null, phone: null, email: null });
        }),
      );
      const { queryClient } = renderShell();
      await signedIn(queryClient);
      await screen.findAllByRole('link', { name: 'Usuários' });
      expect(asked).toBe(false);
    });

    it('has "Minha conta" as a ghost button link with an accessible name, icon-only on phones', async () => {
      renderShell();
      const link = await screen.findByRole('link', { name: 'Minha conta' });
      expect(link).toHaveAttribute('href', '/minha-conta');
      expect(link).toHaveAttribute('aria-label', 'Minha conta');
      expect(link).toHaveAttribute('data-slot', 'button');
      expect(link).toHaveClass('min-h-11', 'min-w-11', 'cursor-pointer');
      expect(link).not.toHaveClass('underline');
      expect(link.querySelector('span')).toHaveClass('hidden', 'sm:inline');
    });

    it('has "Sair" as an icon with an accessible name and our tooltip', async () => {
      renderShell();
      const button = screen.getByRole('button', { name: 'Sair' });
      expect(button).toHaveAttribute('aria-label', 'Sair');
      expect(button).toHaveAttribute('data-slot', 'button');
      expect(button).toHaveClass('min-h-11', 'min-w-11', 'cursor-pointer');
      expect(button).toHaveTextContent('');
      expect(button).not.toHaveAttribute('title');
      const user = userEvent.setup();
      while (document.activeElement !== button) await user.tab();
      expect(screen.getByRole('tooltip')).toHaveTextContent('Sair');
    });

    it('has the accessibility menu', async () => {
      renderShell();
      await userEvent
        .setup()
        .click(within(header()).getByRole('button', { name: 'Acessibilidade' }));
      expect(await screen.findByRole('dialog', { name: 'Acessibilidade' })).toBeInTheDocument();
    });

    it('keeps the three buttons together at the right edge, apart from the logo', () => {
      renderShell();
      const actions = screen.getByRole('button', { name: 'Sair' }).parentElement!;
      expect(actions).toContainElement(screen.getByRole('button', { name: 'Acessibilidade' }));
      expect(actions).toContainElement(screen.getByRole('link', { name: 'Minha conta' }));
      expect(actions).toHaveClass('ml-auto', 'gap-1');
    });
  });

  it('marks the active sidebar link with the accent background', () => {
    renderShell();
    const [sideLink] = screen.getAllByRole('link', { name: 'Início' });
    expect(sideLink).toHaveClass('bg-accent', 'text-accent-foreground');
    expect(sideLink).toHaveAttribute('aria-current', 'page');
  });

  it('marks the active bottom link with weight and the yellow bar', () => {
    renderShell();
    const bottomLink = screen.getAllByRole('link', { name: 'Início' })[1];
    expect(bottomLink).toHaveClass('font-semibold', 'text-link', 'before:bg-accent');
    expect(bottomLink).toHaveAttribute('aria-current', 'page');
  });

  it('leaves inactive links without the active styles', () => {
    renderShellAt('/entrar');
    for (const link of screen.getAllByRole('link', { name: 'Início' })) {
      expect(link).not.toHaveClass('bg-accent');
      expect(link).not.toHaveClass('font-semibold');
      expect(link).not.toHaveAttribute('aria-current');
      expect(link).toHaveClass('text-muted-foreground');
    }
  });

  describe('navigation filtered by permission', () => {
    it('shows "Usuários" and "Auditoria" to an admin, in both navigations', async () => {
      renderShell();
      // Past five items the bottom bar keeps four and the rest sit behind "Mais".
      expect(await screen.findAllByRole('link', { name: 'Usuários' })).toHaveLength(1);
      expect(screen.getAllByRole('link', { name: 'Auditoria' })).toHaveLength(1);
      expect(screen.getAllByRole('link', { name: 'Usuários' })[0]).toHaveAttribute(
        'href',
        '/usuarios',
      );
      expect(screen.getAllByRole('link', { name: 'Auditoria' })[0]).toHaveAttribute(
        'href',
        '/auditoria',
      );
    });

    it('shows "Configurações" to an admin in the sidebar, linking to /configuracoes', async () => {
      renderShell();
      const links = await screen.findAllByRole('link', { name: 'Configurações' });
      expect(links).toHaveLength(1);
      expect(links[0]).toHaveAttribute('href', '/configuracoes');
    });

    it('shows "Atletas" to an admin, linking to /atletas in both navigations', async () => {
      renderShell();
      const links = await screen.findAllByRole('link', { name: 'Atletas' });
      expect(links).toHaveLength(2);
      expect(links[0]).toHaveAttribute('href', '/atletas');
    });

    it('keeps four items and a "Mais" button in the bottom bar when there are more than five', async () => {
      renderShell();
      await screen.findAllByRole('link', { name: 'Atletas' });
      const [side, bottom] = screen.getAllByRole('navigation', { name: 'Navegação principal' });
      expect(within(side!).getAllByRole('link')).toHaveLength(15);
      expect(within(bottom!).getAllByRole('link')).toHaveLength(4);
      expect(within(bottom!).getByRole('button', { name: 'Mais' })).toHaveClass('min-h-11');
    });

    it('keeps one item less when the text is large, so the labels still fit', async () => {
      setPreferences({ textSize: 125 });
      renderShell();
      await screen.findAllByRole('link', { name: 'Usuários' });
      const bottom = screen.getAllByRole('navigation', { name: 'Navegação principal' })[1]!;
      expect(within(bottom).getAllByRole('link')).toHaveLength(3);
      expect(within(bottom).getByRole('button', { name: 'Mais' })).toBeInTheDocument();
      act(() => setPreferences({ textSize: 110 }));
      expect(within(bottom).getAllByRole('link')).toHaveLength(4);
      resetPreferences();
    });

    it('opens the other items from "Mais" and closes after choosing one', async () => {
      const user = userEvent.setup();
      renderShell();
      await screen.findAllByRole('link', { name: 'Atletas' });

      await user.click(screen.getByRole('button', { name: 'Mais' }));
      const dialog = await screen.findByRole('dialog', { name: 'Mais opções' });
      expect(within(dialog).getByRole('link', { name: 'Auditoria' })).toHaveAttribute(
        'href',
        '/auditoria',
      );
      expect(within(dialog).getByRole('link', { name: 'Configurações' })).toHaveAttribute(
        'href',
        '/configuracoes',
      );
      await user.click(within(dialog).getByRole('link', { name: 'Auditoria' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('shows no "Mais" button when everything fits in five items', async () => {
      mockSession({
        ...coachUser,
        id: 'user-guardian',
        roles: [],
        derived: { athleteIds: [], guardianOfAthleteIds: ['a'] },
      });
      const { queryClient } = renderShell();
      await signedIn(queryClient);
      expect(screen.queryByRole('button', { name: 'Mais' })).not.toBeInTheDocument();
    });

    it('shows "Inscrições" to an admin, linking to /inscricoes in both navigations', async () => {
      renderShell();
      const links = await screen.findAllByRole('link', { name: 'Inscrições' });
      expect(links).toHaveLength(2);
      expect(links[0]).toHaveAttribute('href', '/inscricoes');
    });

    it('shows "Grupos" to an admin, linking to /grupos', async () => {
      renderShell();
      const links = await screen.findAllByRole('link', { name: 'Grupos' });
      expect(links[0]).toHaveAttribute('href', '/grupos');
    });

    it('shows "Grupos" to a coach, behind "Mais" on a phone, and not "Inscrições"', async () => {
      mockSession(coachUser);
      const user = userEvent.setup();
      renderShell();
      const links = await screen.findAllByRole('link', { name: 'Grupos' });
      expect(links).toHaveLength(1);
      expect(links[0]).toHaveAttribute('href', '/grupos');
      await user.click(screen.getByRole('button', { name: 'Mais' }));
      const more = await screen.findByRole('navigation', { name: 'Mais opções' });
      expect(within(more).getByRole('link', { name: 'Grupos' })).toHaveAttribute('href', '/grupos');
      expect(screen.queryByRole('link', { name: 'Inscrições' })).not.toBeInTheDocument();
    });

    it('hides "Grupos" from someone with no staff role', async () => {
      mockSession({
        ...coachUser,
        roles: [],
        derived: { athleteIds: ['athlete-1'], guardianOfAthleteIds: [] },
      });
      const { queryClient } = renderShell();
      await signedIn(queryClient);
      expect(screen.queryByRole('link', { name: 'Grupos' })).not.toBeInTheDocument();
    });

    it('hides "Inscrições" from a coach', async () => {
      mockSession(coachUser);
      const { queryClient } = renderShell();
      await signedIn(queryClient);
      expect(screen.queryByRole('link', { name: 'Inscrições' })).not.toBeInTheDocument();
    });

    it('hides "Configurações" from a coach', async () => {
      mockSession(coachUser);
      const { queryClient } = renderShell();
      await signedIn(queryClient);
      expect(screen.queryByRole('link', { name: 'Configurações' })).not.toBeInTheDocument();
    });

    it('shows "Atletas" to a coach, linking to /atletas in both navigations', async () => {
      mockSession(coachUser);
      renderShell();
      const links = await screen.findAllByRole('link', { name: 'Atletas' });
      expect(links).toHaveLength(2);
      for (const link of links) expect(link).toHaveAttribute('href', '/atletas');
    });

    it('hides "Atletas" from a guardian', async () => {
      mockSession({
        ...coachUser,
        id: 'user-guardian',
        roles: [],
        derived: { athleteIds: [], guardianOfAthleteIds: ['a'] },
      });
      const { queryClient } = renderShell();
      await signedIn(queryClient);
      expect(screen.queryByRole('link', { name: 'Atletas' })).not.toBeInTheDocument();
    });

    it('shows "Treinos" to a coach, linking to /treinos in both navigations', async () => {
      mockSession(coachUser);
      renderShell();
      const links = await screen.findAllByRole('link', { name: 'Treinos' });
      expect(links).toHaveLength(2);
      for (const link of links) expect(link).toHaveAttribute('href', '/treinos');
    });

    it('shows "Treinos" to management and keeps their other items in the bottom bar', async () => {
      mockSession({ ...coachUser, id: 'user-management', roles: ['management'] });
      renderShell();
      const links = await screen.findAllByRole('link', { name: 'Treinos' });
      expect(links[0]).toHaveAttribute('href', '/treinos');
      const bottom = screen.getAllByRole('navigation', { name: 'Navegação principal' })[1];
      for (const name of ['Início', 'Inscrições', 'Atletas', 'Documentos']) {
        expect(within(bottom!).getByRole('link', { name })).toBeVisible();
      }
    });

    it('keeps "Treinos" in the bottom bar of a coach, who has no other section', async () => {
      mockSession(coachUser);
      renderShell();
      const bottom = screen.getAllByRole('navigation', { name: 'Navegação principal' })[1];
      expect(await within(bottom!).findByRole('link', { name: 'Treinos' })).toBeVisible();
    });

    it('hides "Treinos" from a guardian', async () => {
      mockSession({
        ...coachUser,
        id: 'user-guardian',
        roles: [],
        derived: { athleteIds: [], guardianOfAthleteIds: ['a'] },
      });
      const { queryClient } = renderShell();
      await signedIn(queryClient);
      expect(screen.queryByRole('link', { name: 'Treinos' })).not.toBeInTheDocument();
    });

    it.each([
      ['a coach', coachUser],
      ['management', { ...coachUser, id: 'user-management', roles: ['management' as const] }],
    ])('shows "Minha semana" to %s, linking to /semana', async (_, user) => {
      mockSession(user);
      renderShell();
      const links = await screen.findAllByRole('link', { name: 'Minha semana' });
      expect(links[0]).toHaveAttribute('href', '/semana');
    });

    it('keeps "Minha semana" in the bottom bar of a coach, with the rest behind "Mais"', async () => {
      mockSession(coachUser);
      renderShell();
      const bottom = screen.getAllByRole('navigation', { name: 'Navegação principal' })[1];
      expect(await within(bottom!).findByRole('link', { name: 'Minha semana' })).toBeVisible();
      expect(
        within(bottom!)
          .getAllByRole('link')
          .map((link) => link.textContent),
      ).toEqual(['Início', 'Atletas', 'Treinos', 'Minha semana']);
      expect(within(bottom!).getByRole('button', { name: 'Mais' })).toBeVisible();
    });

    it('puts "Minha semana" behind "Mais" for management, whose bar does not change', async () => {
      mockSession({ ...coachUser, id: 'user-management', roles: ['management'] });
      renderShell();
      const user = userEvent.setup();
      const bottom = screen.getAllByRole('navigation', { name: 'Navegação principal' })[1];
      await user.click(await within(bottom!).findByRole('button', { name: 'Mais' }));
      const more = await screen.findByRole('navigation', { name: 'Mais opções' });
      expect(within(more).getByRole('link', { name: 'Minha semana' })).toHaveAttribute(
        'href',
        '/semana',
      );
      const names = within(bottom!)
        .getAllByRole('link')
        .map((link) => link.textContent);
      expect(names).toEqual(['Início', 'Inscrições', 'Atletas', 'Documentos']);
    });

    it('hides "Minha semana" from a guardian', async () => {
      mockSession({
        ...coachUser,
        id: 'user-guardian',
        roles: [],
        derived: { athleteIds: [], guardianOfAthleteIds: ['a'] },
      });
      const { queryClient } = renderShell();
      await signedIn(queryClient);
      expect(screen.queryByRole('link', { name: 'Minha semana' })).not.toBeInTheDocument();
    });

    it('hides the admin items from a coach but keeps "Início"', async () => {
      mockSession(coachUser);
      const { queryClient } = renderShell();
      await signedIn(queryClient);
      expect(screen.queryByRole('link', { name: 'Usuários' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Auditoria' })).not.toBeInTheDocument();
      expect(screen.getAllByRole('link', { name: 'Início' })).toHaveLength(2);
    });

    it('shows "Mural" to every signed-in user, including guardians, linking to /mural', async () => {
      mockSession({
        ...coachUser,
        id: 'user-guardian',
        roles: [],
        derived: { athleteIds: [], guardianOfAthleteIds: ['a'] },
      });
      renderShell();
      const links = await screen.findAllByRole('link', { name: 'Mural' });
      expect(links).toHaveLength(2);
      for (const link of links) expect(link).toHaveAttribute('href', '/mural');
    });

    it('shows "Estoque" with the low-stock badge to management and admin', async () => {
      mockSession({ ...coachUser, id: 'user-management', roles: ['management'] });
      server.use(
        http.get('*/api/inventory/summary', () =>
          HttpResponse.json({ lowStockCount: 3, openLoansCount: 0 }),
        ),
      );
      renderShell();
      const link = await screen.findByRole('link', { name: /Estoque/ });
      expect(link).toHaveAttribute('href', '/estoque');
      expect(await within(link).findByText('3')).toBeVisible();
      expect(within(link).getByText('3 tamanhos com estoque baixo')).toBeInTheDocument();
    });

    it('hides "Estoque" from a coach and never requests the inventory summary', async () => {
      mockSession(coachUser);
      let summaryCalled = false;
      server.use(
        http.get('*/api/inventory/summary', () => {
          summaryCalled = true;
          return HttpResponse.json({ lowStockCount: 4, openLoansCount: 0 });
        }),
      );
      const { queryClient } = renderShell();
      await signedIn(queryClient);
      expect(screen.queryByRole('link', { name: /Estoque/ })).not.toBeInTheDocument();
      expect(summaryCalled).toBe(false);
    });

    it('hides "Estoque" from a guardian and never requests the inventory summary', async () => {
      mockSession({
        ...coachUser,
        id: 'user-guardian',
        roles: [],
        derived: { athleteIds: [], guardianOfAthleteIds: ['a'] },
      });
      let summaryCalled = false;
      server.use(
        http.get('*/api/inventory/summary', () => {
          summaryCalled = true;
          return HttpResponse.json({ lowStockCount: 2, openLoansCount: 0 });
        }),
      );
      const { queryClient } = renderShell();
      await signedIn(queryClient);
      expect(screen.queryByRole('link', { name: /Estoque/ })).not.toBeInTheDocument();
      expect(summaryCalled).toBe(false);
    });
  });

  describe('"Site" entry', () => {
    it.each([
      ['management', { ...coachUser, id: 'user-management', roles: ['management' as const] }],
      ['admin', adminUser],
    ])('shows "Site" to %s, linking to /site', async (_, user) => {
      mockSession(user);
      renderShell();
      // With this many entries the bottom bar keeps four and "Mais": "Site" is in the side menu.
      expect(await screen.findByRole('link', { name: 'Site' })).toHaveAttribute('href', '/site');
    });

    it.each([
      ['a coach', coachUser],
      [
        'a guardian',
        {
          ...coachUser,
          id: 'user-guardian',
          roles: [] as [],
          derived: { athleteIds: [], guardianOfAthleteIds: ['a'] },
        },
      ],
      [
        'an athlete',
        {
          ...coachUser,
          id: 'user-athlete',
          roles: [] as [],
          derived: { athleteIds: ['a'], guardianOfAthleteIds: [] },
        },
      ],
    ])('hides "Site" from %s', async (_, user) => {
      mockSession(user);
      const { queryClient } = renderShell();
      await signedIn(queryClient);
      expect(screen.queryByRole('link', { name: 'Site' })).not.toBeInTheDocument();
    });
  });

  describe('logout', () => {
    const health = () =>
      http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' }));

    it('calls the API, clears the cache and goes to /entrar', async () => {
      let called = false;
      server.use(
        http.post('*/api/auth/logout', () => {
          called = true;
          mockNoSession();
          return new HttpResponse(null, { status: 204 });
        }),
        health(),
      );
      const { router, queryClient } = renderRoutes('/');
      await userEvent.click(await screen.findByRole('button', { name: 'Sair' }));
      expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
      expect(called).toBe(true);
      expect(router.state.location.pathname).toBe('/entrar');
      await expect.poll(() => queryClient.getQueryCache().getAll().length).toBe(0);
    });

    it('also leaves when the session was already gone (401)', async () => {
      server.use(
        http.post('*/api/auth/logout', () => {
          mockNoSession();
          return HttpResponse.json(errorBody('unauthorized', 'Entre para continuar.'), {
            status: 401,
          });
        }),
        health(),
      );
      renderRoutes('/');
      await userEvent.click(await screen.findByRole('button', { name: 'Sair' }));
      expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
    });

    it('stays logged in and explains when the logout fails for another reason', async () => {
      server.use(
        http.post('*/api/auth/logout', () =>
          HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
        ),
        health(),
      );
      renderRoutes('/');
      await userEvent.click(await screen.findByRole('button', { name: 'Sair' }));
      expect(await inToasts().findByRole('alert')).toHaveTextContent(
        'Não foi possível sair agora. Tente novamente.',
      );
      expect(screen.getByRole('heading', { level: 1, name: anyGreeting })).toBeInTheDocument();
    });
  });
});

describe('the tab bar flag for the toasts', () => {
  it('is set on the page while the shell is shown, and removed when it leaves', () => {
    const { unmount } = renderShell();
    expect(document.documentElement).toHaveAttribute('data-tab-bar');
    unmount();
    expect(document.documentElement).not.toHaveAttribute('data-tab-bar');
  });
});
