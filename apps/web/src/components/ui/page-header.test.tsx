import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { Button } from './button';
import { PageHeader } from './page-header';

describe('PageHeader', () => {
  it('renders the title as the one level-1 heading', () => {
    render(<PageHeader title="Usuários" />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Usuários' })).toBeInTheDocument();
  });

  it('shows the description under the title when there is one', () => {
    render(<PageHeader title="Usuários" description="Quem acessa o painel." />);
    expect(screen.getByText('Quem acessa o painel.')).toBeInTheDocument();
  });

  it('puts the actions in the header group, named by the title', () => {
    render(<PageHeader title="Eventos" actions={<Button>Novo evento</Button>} />);
    const header = screen.getByRole('group', { name: 'Eventos' });
    expect(within(header).getByRole('button', { name: 'Novo evento' })).toBeInTheDocument();
  });

  it('renders no actions area when there are no actions', () => {
    render(<PageHeader title="Eventos" />);
    expect(screen.queryByTestId('page-header-actions')).not.toBeInTheDocument();
  });

  it('lets the action fill the width below md and sit at its size from md', () => {
    render(<PageHeader title="Eventos" actions={<Button>Novo evento</Button>} />);
    const actions = screen.getByTestId('page-header-actions');
    expect(actions).toHaveClass('w-full', 'md:w-auto');
  });

  it('keeps each action at its own height beside a taller one from md', () => {
    render(<PageHeader title="Eventos" actions={<Button>Novo evento</Button>} />);
    expect(screen.getByTestId('page-header-actions')).toHaveClass('md:flex-row', 'md:items-start');
  });

  describe('the way back', () => {
    const back = { to: '/atletas', label: 'Voltar aos atletas' };
    const show = (props: Partial<React.ComponentProps<typeof PageHeader>> = {}) =>
      render(
        <MemoryRouter>
          <PageHeader title="Maria Clara" back={back} {...props} />
        </MemoryRouter>,
      );
    const link = () => screen.getByRole('link', { name: back.label });

    it('is a button that says where it goes, in words, on every width', () => {
      show();
      expect(link()).toHaveAttribute('href', '/atletas');
      expect(link()).toHaveAttribute('data-slot', 'button');
      const label = within(link()).getByText(back.label);
      expect(label.className).not.toMatch(/sr-only|hidden/);
    });

    it('stays inside the content, at the left edge of the title: never in the page padding', () => {
      show();
      const group = screen.getByRole('group', { name: 'Maria Clara' });
      expect(group.firstElementChild).toBe(link());
      // The `after:` ones are the touch area, on the button itself.
      const own = link()
        .className.split(' ')
        .filter((name) => !name.includes('after:'));
      expect(own.join(' ')).not.toMatch(/(^|[\s:])(absolute|fixed|-m[lx]?-|-?(left|right)-)/);
    });

    it('has a row of its own above the title, so it never moves the title aside', () => {
      show({ actions: <Button>Editar</Button> });
      const title = screen.getByRole('heading', { level: 1 });
      expect(link().parentElement).toHaveClass('flex-col');
      expect(link().nextElementSibling).toContainElement(title);
      expect(link().nextElementSibling).toContainElement(
        screen.getByRole('button', { name: 'Editar' }),
      );
    });

    it('has a touch area of 44 px, also where it is drawn smaller', () => {
      show();
      expect(link()).toHaveClass('min-h-11', 'relative', 'md:after:absolute', 'md:after:h-11');
    });
  });
});
