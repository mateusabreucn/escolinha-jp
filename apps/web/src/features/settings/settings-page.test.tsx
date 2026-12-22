import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser, mockSession } from '@/test/api-mocks';
import { renderRoutes } from '@/test/render-routes';

const CATALOGS = [
  ['Categorias', '/configuracoes/categorias'],
  ['Níveis técnicos', '/configuracoes/niveis'],
  ['Modalidades', '/configuracoes/modalidades'],
  ['Provas', '/configuracoes/provas'],
  ['Tipos de documento', '/configuracoes/tipos-de-documento'],
  ['Locais', '/configuracoes/locais'],
  ['Categorias de estoque', '/configuracoes/categorias-de-estoque'],
] as const;

describe('/configuracoes', () => {
  it('lists the seven catalogs, each linking to its screen', async () => {
    mockSession(adminUser);
    renderRoutes('/configuracoes');
    expect(await screen.findByRole('heading', { name: 'Configurações', level: 1 })).toBeVisible();
    const list = await screen.findByRole('list', { name: 'Cadastros' });
    const links = within(list).getAllByRole('link');
    expect(links).toHaveLength(CATALOGS.length);
    for (const [name, href] of CATALOGS) {
      const link = links.find((candidate) => candidate.getAttribute('href') === href);
      expect(link).toBeDefined();
      expect(link).toHaveTextContent(name);
    }
  });

  it('shows the no-permission state to a coach, with no catalog links', async () => {
    mockSession(coachUser);
    renderRoutes('/configuracoes');
    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Cadastros' })).not.toBeInTheDocument();
  });

  it('answers an unknown catalog with a way back', async () => {
    mockSession(adminUser);
    renderRoutes('/configuracoes/inexistente');
    expect(await screen.findByText('Esse cadastro não existe.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Voltar às configurações' })).toHaveAttribute(
      'href',
      '/configuracoes',
    );
  });
});

describe('the way back from a settings page', () => {
  const PAGES = [
    '/configuracoes/modalidades',
    '/configuracoes/fundacao',
    '/configuracoes/frequencia',
    '/configuracoes/competicoes',
  ];

  it.each(PAGES)(
    'is a ghost button with a left arrow on %s, and goes back to the list',
    async (path) => {
      mockSession(adminUser);
      const { router } = renderRoutes(path);
      // The menu has its own "Configurações" link: the way back is the one in the page.
      const back = await within(await screen.findByRole('main')).findByRole('link', {
        name: 'Configurações',
      });
      expect(back).toHaveAttribute('href', '/configuracoes');
      expect(back).toHaveAttribute('data-slot', 'button');
      // The ghost variant: body text colour and a hover background, never the blue link colour.
      expect(back).toHaveClass('text-foreground', 'hover:bg-muted', 'cursor-pointer');
      expect(back).not.toHaveClass('text-primary');
      expect(back).not.toHaveClass('underline');
      expect(back.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
      await userEvent.click(back);
      expect(router.state.location.pathname).toBe('/configuracoes');
    },
  );
});
