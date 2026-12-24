import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { Button } from './button';
import { Page, PageActions, PageColumns, PageToolbar } from './page';

function renderPage(page: React.ReactNode) {
  return render(<MemoryRouter>{page}</MemoryRouter>);
}

const slot = (name: string) => document.querySelector<HTMLElement>(`[data-slot="${name}"]`)!;

describe('Page', () => {
  it('puts the title, the actions and the toolbar in the top area and the rest in the content', () => {
    renderPage(
      <Page
        title="Usuários"
        description="Quem acessa o painel."
        actions={<Button>Novo usuário</Button>}
        toolbar={<p>filtros</p>}
      >
        <p>lista</p>
      </Page>,
    );
    const top = within(slot('page-top'));
    expect(top.getByRole('heading', { level: 1, name: 'Usuários' })).toBeInTheDocument();
    expect(top.getByText('Quem acessa o painel.')).toBeInTheDocument();
    expect(top.getByRole('button', { name: 'Novo usuário' })).toBeInTheDocument();
    expect(top.getByText('filtros')).toBeInTheDocument();
    expect(top.queryByText('lista')).not.toBeInTheDocument();
    expect(within(slot('page-content')).getByText('lista')).toBeInTheDocument();
  });

  it('never centres the page or caps its width: the content starts under the title', () => {
    renderPage(
      <Page title="Usuários">
        <p>lista</p>
      </Page>,
    );
    for (const element of slot('page').querySelectorAll('*')) {
      expect(element.className).not.toMatch(/\bmx-auto\b/);
    }
    expect(slot('page').outerHTML).not.toMatch(/max-w-/);
  });

  it('keeps a form at a readable width, still at the left edge', () => {
    renderPage(
      <Page title="Novo evento" width="form">
        <p>campos</p>
      </Page>,
    );
    const body = slot('page-body');
    expect(body.className).toMatch(/max-w-/);
    expect(body.className).not.toMatch(/mx-auto/);
  });

  it('leaves no toolbar band when nothing fills it', () => {
    renderPage(<Page title="Documentos">conteúdo</Page>);
    // Only the empty outlet of `PageToolbar` is in it, and then the row is not displayed.
    expect(slot('page-toolbar').children).toHaveLength(1);
    expect(slot('page-toolbar-outlet')).toBeEmptyDOMElement();
    expect(slot('page-toolbar').className).toContain(
      'has-[>[data-slot=page-toolbar-outlet]:only-child:empty]:hidden',
    );
  });

  it('receives the actions and the filters of a component deeper in the content', () => {
    renderPage(
      <Page title="Estoque" toolbar={<p>abas</p>}>
        <div>
          <PageActions>
            <Button>Novo item</Button>
          </PageActions>
          <PageToolbar>
            <p>filtros da aba</p>
          </PageToolbar>
          <p>itens</p>
        </div>
      </Page>,
    );
    const header = screen.getByRole('group', { name: 'Estoque' });
    expect(within(header).getByRole('button', { name: 'Novo item' })).toBeInTheDocument();
    const toolbar = slot('page-toolbar');
    // The tabs of the page come before the filters of the open tab, for the eye and for Tab.
    expect(toolbar.textContent).toBe('abasfiltros da aba');
    expect(slot('page-content').textContent).toBe('itens');
  });

  it('renders the actions and filters in place outside a page, so a tab works on its own', () => {
    render(
      <PageActions>
        <Button>Novo item</Button>
      </PageActions>,
    );
    expect(screen.getByRole('button', { name: 'Novo item' })).toBeInTheDocument();
  });

  it('names the scroll area after the page', () => {
    renderPage(<Page title="Usuários">conteúdo</Page>);
    expect(slot('page-content')).toHaveAttribute(
      'aria-labelledby',
      screen.getByRole('heading', { level: 1 }).id,
    );
  });

  it('puts the way back before the title, named by where it leads', () => {
    renderPage(
      <Page title="Locais" back={{ to: '/configuracoes', label: 'Voltar às configurações' }}>
        conteúdo
      </Page>,
    );
    const back = screen.getByRole('link', { name: 'Voltar às configurações' });
    expect(back).toHaveAttribute('href', '/configuracoes');
    expect(
      back.compareDocumentPosition(screen.getByRole('heading', { level: 1 })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe('PageColumns', () => {
  it('is one column until there is room for two', () => {
    render(<PageColumns data-testid="columns">x</PageColumns>);
    expect(screen.getByTestId('columns')).toHaveClass('grid', 'xl:grid-cols-2');
    expect(screen.getByTestId('columns').className).not.toMatch(/(^| )grid-cols-2/);
  });
});
