import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { adminUser, coachUser, errorBody, mockNoSession, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { AppShell } from './app-shell';

beforeEach(() => mockSession(adminUser));

function renderShell() {
  return renderShellAt('/');
}

function renderShellAt(path: string) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <AppShell>
          <p>conteúdo</p>
        </AppShell>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AppShell', () => {
  it('renders the brand name and the page content', () => {
    renderShell();
    expect(screen.getByText('Escolinha JP')).toBeInTheDocument();
    expect(screen.getByText('conteúdo')).toBeInTheDocument();
  });

  it('links "Início" to "/" in both navigations', () => {
    renderShell();
    const links = screen.getAllByRole('link', { name: 'Início' });
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).toHaveAttribute('href', '/');
  });

  it('links the header to "Minha conta" for any signed-in user', async () => {
    renderShell();
    const link = await screen.findByRole('link', { name: 'Minha conta' });
    expect(link).toHaveAttribute('href', '/minha-conta');
    expect(link).toHaveClass('min-h-11');
  });

  it('keeps touch targets at least 44px tall (min-h-11)', () => {
    renderShell();
    for (const link of screen.getAllByRole('link', { name: 'Início' })) {
      expect(link).toHaveClass('min-h-11');
    }
  });

  it('shows the shield mark in the header', () => {
    const { container } = renderShell();
    const mark = container.querySelector('header img');
    expect(mark).toHaveAttribute('src', '/brand/shield-mark.png');
    expect(mark).toHaveAttribute('width', '28');
    expect(mark).toHaveAttribute('height', '28');
    expect(mark).toHaveAttribute('alt', '');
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
    expect(bottomLink).toHaveClass('font-semibold', 'text-primary', 'before:bg-accent');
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
      expect(await screen.findAllByRole('link', { name: 'Usuários' })).toHaveLength(2);
      expect(screen.getAllByRole('link', { name: 'Auditoria' })).toHaveLength(2);
      expect(screen.getAllByRole('link', { name: 'Usuários' })[0]).toHaveAttribute(
        'href',
        '/usuarios',
      );
      expect(screen.getAllByRole('link', { name: 'Auditoria' })[0]).toHaveAttribute(
        'href',
        '/auditoria',
      );
    });

    it('shows "Configurações" to an admin, linking to /configuracoes in both navigations', async () => {
      renderShell();
      const links = await screen.findAllByRole('link', { name: 'Configurações' });
      expect(links).toHaveLength(2);
      expect(links[0]).toHaveAttribute('href', '/configuracoes');
    });

    it('shows "Inscrições" to an admin, linking to /inscricoes in both navigations', async () => {
      renderShell();
      const links = await screen.findAllByRole('link', { name: 'Inscrições' });
      expect(links).toHaveLength(2);
      expect(links[0]).toHaveAttribute('href', '/inscricoes');
    });

    it('hides "Inscrições" from a coach', async () => {
      mockSession(coachUser);
      renderShell();
      expect(await screen.findByText('Caio Treinador')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Inscrições' })).not.toBeInTheDocument();
    });

    it('hides "Configurações" from a coach', async () => {
      mockSession(coachUser);
      renderShell();
      expect(await screen.findByText('Caio Treinador')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Configurações' })).not.toBeInTheDocument();
    });

    it('hides the admin items from a coach but keeps "Início"', async () => {
      mockSession(coachUser);
      renderShell();
      expect(await screen.findByText('Caio Treinador')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Usuários' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Auditoria' })).not.toBeInTheDocument();
      expect(screen.getAllByRole('link', { name: 'Início' })).toHaveLength(2);
    });
  });

  describe('logout', () => {
    const health = () =>
      http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' }));

    it('shows the person name and a labelled "Sair" button in the header', async () => {
      renderShell();
      expect(await screen.findByText('Ana Administradora')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Sair' })).toBeInTheDocument();
    });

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
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Não foi possível sair agora. Tente novamente.',
      );
      expect(screen.getByRole('heading', { name: 'Início' })).toBeInTheDocument();
    });
  });
});
