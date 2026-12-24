import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Inbox } from 'lucide-react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CellLink, DataList, RowAction, RowLink, type DataColumn } from './data-list';
import { EmptyState } from './empty-state';
import { StatusBadge } from './status-badge';

interface Person {
  id: string;
  name: string;
  email: string;
  age: number;
  active: boolean;
}

const people: Person[] = [
  { id: '1', name: 'Maria Souza', email: 'maria@example.org', age: 31, active: true },
  { id: '2', name: 'João Lima', email: 'joao@example.org', age: 24, active: false },
];

const columns: DataColumn<Person>[] = [
  { key: 'name', label: 'Nome', render: (p) => p.name, width: '1.4fr' },
  { key: 'email', label: 'E-mail', render: (p) => p.email, slot: 'subtitle', width: '1.6fr' },
  {
    key: 'age',
    label: 'Idade',
    render: (p) => `${p.age} anos`,
    slot: 'body',
    labelOnCard: true,
    width: '6rem',
  },
  {
    key: 'status',
    label: 'Situação',
    render: (p) => (
      <StatusBadge status={p.active ? 'active' : 'inactive'}>
        {p.active ? 'Ativo' : 'Inativo'}
      </StatusBadge>
    ),
    slot: 'badge',
    width: '6rem',
  },
];

function renderList(props: Partial<React.ComponentProps<typeof DataList<Person>>> = {}) {
  return render(
    <MemoryRouter>
      <DataList<Person>
        label="Pessoas"
        columns={columns}
        items={people}
        getKey={(p) => p.id}
        getLabel={(p) => p.name}
        {...props}
      />
    </MemoryRouter>,
  );
}

describe('DataList: table semantics', () => {
  it('is a named table with a column header for every column and for the actions', () => {
    renderList({ actions: () => <RowAction label="Editar" onClick={() => undefined} /> });
    const table = screen.getByRole('table', { name: 'Pessoas' });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.textContent);
    expect(headers).toEqual(['Nome', 'E-mail', 'Idade', 'Situação', 'Ações']);
  });

  it('has one row per item, named by the item, with the name as its row header', () => {
    renderList();
    const row = screen.getByRole('row', { name: 'Maria Souza' });
    expect(within(row).getByRole('rowheader')).toHaveTextContent('Maria Souza');
    expect(within(row).getAllByRole('cell')).toHaveLength(3);
    expect(screen.getByRole('row', { name: 'João Lima' })).toBeInTheDocument();
  });

  it('renders every value once: one DOM tree for both layouts', () => {
    renderList();
    expect(screen.getAllByText('maria@example.org')).toHaveLength(1);
    expect(screen.getAllByText('Maria Souza')).toHaveLength(1);
  });

  it('puts the header row in the desktop layout only', () => {
    renderList();
    const header = screen.getAllByRole('columnheader')[0]!.closest('[role="row"]')!;
    expect(header).toHaveClass('hidden', 'as-table:grid');
  });
});

describe('DataList: responsive layout classes', () => {
  it('turns each row into a card below md and a 48 px hairline row from md', () => {
    renderList();
    const row = screen.getByRole('row', { name: 'Maria Souza' });
    expect(row).toHaveClass('rounded-md', 'border', 'p-3');
    expect(row).toHaveClass(
      'as-table:min-h-12',
      'as-table:rounded-none',
      'as-table:border-0',
      'as-table:border-b',
    );
    expect(row).toHaveClass('as-table:hover:bg-muted');
  });

  it('shares one column template between the header and the rows', () => {
    renderList();
    const row = screen.getByRole('row', { name: 'Maria Souza' });
    const header = screen.getAllByRole('columnheader')[0]!.closest('[role="row"]')!;
    const template = row.style.getPropertyValue('--cols');
    expect(template).toBe('minmax(0,1.4fr) minmax(0,1.6fr) minmax(0,6rem) minmax(0,6rem)');
    expect((header as HTMLElement).style.getPropertyValue('--cols')).toBe(template);
    expect(row).toHaveClass('as-table:grid-cols-[var(--cols)]');
  });

  it('hides a column below md when it says hideBelow', () => {
    renderList({
      columns: columns.map((c) => (c.key === 'age' ? { ...c, hideBelow: 'md' as const } : c)),
    });
    const row = screen.getByRole('row', { name: 'Maria Souza' });
    const age = within(row).getByText('31 anos').closest('[role="cell"]');
    expect(age).toHaveClass('hidden', 'as-table:block');
  });

  it('shows the status badge top right of the card', () => {
    renderList();
    const badge = screen.getAllByText('Ativo')[0]!.closest('[role="cell"]');
    expect(badge).toHaveClass('col-start-2', 'row-start-1');
  });

  it('labels a value on the card only when the column asks, and hides the label from md', () => {
    renderList();
    const row = screen.getByRole('row', { name: 'Maria Souza' });
    const label = within(row).getByText('Idade:');
    expect(label).toHaveClass('as-table:hidden');
    expect(within(row).queryByText('E-mail:')).not.toBeInTheDocument();
  });

  it('truncates plain text from md, with no native tooltip', () => {
    renderList();
    const email = screen.getByText('maria@example.org');
    expect(document.querySelector('[title]')).toBeNull();
    expect(email).toHaveClass('cut-cells:truncate');
    expect(email).toHaveClass('[overflow-wrap:anywhere]');
  });

  it('indents a nested row and exposes its level', () => {
    renderList({
      items: undefined,
      sections: [
        {
          id: 'all',
          rows: [{ item: people[0]! }, { item: people[1]!, depth: 1 }],
        },
      ],
    });
    expect(screen.getByRole('row', { name: 'João Lima' })).toHaveAttribute('aria-level', '2');
    expect(screen.getByRole('row', { name: 'Maria Souza' })).toHaveAttribute('aria-level', '1');
  });
});

describe('DataList: actions and row link', () => {
  it('renders the actions of each row in the last cell, right aligned from md', () => {
    renderList({
      actions: (p) => <RowAction label="Editar" ariaLabel={`Editar ${p.name}`} />,
    });
    const row = screen.getByRole('row', { name: 'Maria Souza' });
    const button = within(row).getByRole('button', { name: 'Editar Maria Souza' });
    expect(button.closest('[role="cell"]')).toHaveClass('as-table:justify-end');
  });

  it('makes the name a link that covers the row when the screen has a detail page', () => {
    renderList({ rowHref: (p) => `/pessoas/${p.id}` });
    const row = screen.getByRole('row', { name: 'Maria Souza' });
    const link = within(row).getByRole('link', { name: 'Maria Souza' });
    expect(link).toHaveAttribute('href', '/pessoas/1');
    expect(link).toHaveClass('after:absolute', 'after:inset-0');
    expect(row).toHaveClass('relative');
  });

  it('does not render a link without rowHref', () => {
    renderList();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('runs an action without following the row link', async () => {
    const onEdit = vi.fn();
    function Where() {
      return <p data-testid="where">{useLocation().pathname}</p>;
    }
    render(
      <MemoryRouter initialEntries={['/lista']}>
        <Where />
        <DataList<Person>
          label="Pessoas"
          columns={columns}
          items={people}
          getKey={(p) => p.id}
          getLabel={(p) => p.name}
          rowHref={(p) => `/pessoas/${p.id}`}
          actions={(p) => (
            <RowAction
              label="Editar"
              ariaLabel={`Editar ${p.name}`}
              onClick={() => void onEdit(p.id)}
            />
          )}
        />
      </MemoryRouter>,
    );
    const button = screen.getByRole('button', { name: 'Editar Maria Souza' });
    expect(button.closest('a')).toBeNull();
    expect(button.closest('[role="cell"]')).toHaveClass('relative', 'z-10');
    await userEvent.click(button);
    expect(onEdit).toHaveBeenCalledWith('1');
    expect(screen.getByTestId('where')).toHaveTextContent('/lista');

    await userEvent.click(screen.getByRole('link', { name: 'Maria Souza' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/pessoas/1');
  });
});

describe('RowAction', () => {
  it('shows icon and text on phones and the icon alone from md, with a tooltip and a name', () => {
    render(<RowAction label="Editar" ariaLabel="Editar Maria Souza" icon={Inbox} />);
    const button = screen.getByRole('button', { name: 'Editar Maria Souza' });
    expect(button).not.toHaveAttribute('title');
    expect(within(button).getByText('Editar')).toHaveClass('as-table:sr-only');
    expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(button).toHaveClass('as-table:w-control-sm', 'as-table:px-0');
  });

  it('keeps the visible text on desktop when there is no icon', () => {
    render(<RowAction label="Papéis" />);
    const label = screen.getByText('Papéis');
    expect(label).not.toHaveClass('as-table:sr-only');
  });

  it('is a compact secondary button: 44 px on phones and 32 px from md', () => {
    render(<RowAction label="Editar" icon={Inbox} />);
    expect(screen.getByRole('button')).toHaveClass('min-h-11', 'md:min-h-control-sm', 'border');
  });
});

describe('DataList: sections', () => {
  it('names each section by its heading', () => {
    renderList({
      items: undefined,
      sections: [
        { id: 'a', heading: 'Velocidade', rows: [{ item: people[0]! }] },
        { id: 'b', heading: 'Fundo', rows: [{ item: people[1]! }] },
      ],
    });
    const group = screen.getByRole('rowgroup', { name: 'Velocidade' });
    expect(within(group).getByRole('heading', { name: 'Velocidade' })).toBeInTheDocument();
    expect(within(group).getByRole('row', { name: 'Maria Souza' })).toBeInTheDocument();
    expect(within(group).queryByRole('row', { name: 'João Lima' })).not.toBeInTheDocument();
  });
});

describe('DataList: loading and empty', () => {
  it('shows skeleton rows with the same column layout while loading', () => {
    renderList({ loading: true, items: undefined, skeletonRows: 3 });
    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');
    const table = screen.getByRole('table', { name: 'Pessoas' });
    expect(table).toHaveAttribute('aria-busy', 'true');
    const rows = table.querySelectorAll('[data-skeleton-row]');
    expect(rows).toHaveLength(3);
    expect((rows[0] as HTMLElement).style.getPropertyValue('--cols')).toBe(
      'minmax(0,1.4fr) minmax(0,1.6fr) minmax(0,6rem) minmax(0,6rem)',
    );
    expect(screen.queryByRole('row', { name: 'Maria Souza' })).not.toBeInTheDocument();
  });

  it('shows the empty node instead of the table when there are no rows', () => {
    renderList({
      items: [],
      empty: <EmptyState icon={Inbox} title="Nenhuma pessoa ainda." />,
    });
    expect(screen.getByText('Nenhuma pessoa ainda.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('dims the rows while a new page loads', () => {
    renderList({ stale: true });
    expect(screen.getByRole('table', { name: 'Pessoas' })).toHaveClass('opacity-60');
  });
});

describe('DataList: wrapping', () => {
  it('wraps instead of truncating a column that asks for it', () => {
    renderList({
      columns: columns.map((c) => (c.key === 'email' ? { ...c, wrap: true } : c)),
    });
    expect(screen.getByText('maria@example.org')).not.toHaveClass('cut-cells:truncate');
  });
});

describe('DataList: custom cells', () => {
  it('lets a custom first column stretch its link over the whole row with RowLink', () => {
    renderList({
      columns: columns.map((c) =>
        c.key === 'name'
          ? {
              ...c,
              render: (p: Person) => (
                <span>
                  <RowLink to={`/pessoas/${p.id}`}>{p.name}</RowLink>
                </span>
              ),
            }
          : c,
      ),
    });
    const link = screen.getByRole('link', { name: 'Maria Souza' });
    expect(link).toHaveAttribute('href', '/pessoas/1');
    expect(link).toHaveClass('after:absolute', 'after:inset-0');
  });

  it('tells a linked name by weight and colour, with the underline only under the pointer', () => {
    renderList({
      columns: columns.map((c) =>
        c.key === 'name'
          ? { ...c, render: (p: Person) => <RowLink to={`/pessoas/${p.id}`}>{p.name}</RowLink> }
          : c.key === 'email'
            ? {
                ...c,
                render: (p: Person) => <CellLink to={`/contato/${p.id}`}>{p.email}</CellLink>,
              }
            : c,
      ),
    });
    for (const name of ['Maria Souza', 'maria@example.org']) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveClass('font-medium', 'text-link', 'hover:underline');
      expect(link).toHaveClass('focus-visible:outline-2');
      expect(link).not.toHaveClass('underline');
    }
  });

  it('keeps a CellLink above the row link and 44 px tall on phones', () => {
    renderList({
      columns: columns.map((c) =>
        c.key === 'email'
          ? { ...c, render: (p: Person) => <CellLink to={`/contato/${p.id}`}>{p.email}</CellLink> }
          : c,
      ),
    });
    const link = screen.getByRole('link', { name: 'maria@example.org' });
    expect(link).toHaveAttribute('href', '/contato/1');
    expect(link).toHaveClass('relative', 'z-10', 'min-h-11', 'as-table:min-h-0');
  });

  describe('a truncated cell', () => {
    /** jsdom has no layout: `cut` says whether the text is wider than its cell. */
    function layout(cut: boolean) {
      vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(100);
      vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(cut ? 180 : 100);
    }
    afterEach(() => vi.restoreAllMocks());

    it('shows the whole text on keyboard focus when it is cut', async () => {
      layout(true);
      renderList({ rowHref: (p: Person) => `/pessoas/${p.id}` });
      await userEvent.tab();
      expect(screen.getByRole('link', { name: 'Maria Souza' })).toHaveFocus();
      expect(screen.getByRole('tooltip')).toHaveTextContent('Maria Souza');
    });

    it('leaves out the field name, which only the phone card shows', () => {
      vi.useFakeTimers();
      try {
        layout(true);
        renderList({
          columns: [
            { key: 'name', label: 'Nome', render: (p: Person) => p.name },
            { key: 'email', label: 'E-mail', labelOnCard: true, render: (p: Person) => p.email },
          ],
        });
        const cell = screen.getByText('maria@example.org');
        vi.spyOn(cell, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 100, 20));
        fireEvent.pointerMove(cell, { pointerType: 'mouse', clientX: 150 });
        act(() => {
          vi.advanceTimersByTime(500);
        });
        expect(screen.getByRole('tooltip')).toHaveTextContent(/^maria@example\.org$/);
      } finally {
        vi.useRealTimers();
      }
    });

    it('shows nothing when the text fits', async () => {
      layout(false);
      renderList({ rowHref: (p: Person) => `/pessoas/${p.id}` });
      await userEvent.tab();
      expect(screen.getByRole('link', { name: 'Maria Souza' })).toHaveFocus();
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
  });

  it('keeps the column names in sight while the rows scroll, from md', () => {
    renderList();
    const header = screen.getAllByRole('columnheader')[0]!.closest('[role="rowgroup"]');
    expect(header).toHaveClass('as-table:sticky', 'as-table:top-0', 'bg-background');
  });

  it('adds the class a screen asks for on one row', () => {
    renderList({ rowClassName: (p: Person) => (p.active ? undefined : 'border-l-4') });
    expect(screen.getByRole('row', { name: 'João Lima' })).toHaveClass('border-l-4');
    expect(screen.getByRole('row', { name: 'Maria Souza' })).not.toHaveClass('border-l-4');
  });
});

describe('DataList: rows that open something', () => {
  const rowButton = {
    label: (p: Person) => `Ver detalhes de ${p.name}`,
    onClick: vi.fn(),
  };

  it('makes the name cell a named button stretched over the row', async () => {
    renderList({ rowButton });
    const button = screen.getByRole('button', { name: 'Ver detalhes de Maria Souza' });
    expect(button).toHaveTextContent('Maria Souza');
    expect(button).toHaveClass('after:absolute', 'after:inset-0');
    await userEvent.click(button);
    expect(rowButton.onClick).toHaveBeenCalledWith(people[0]);
    expect(button).toHaveFocus();
  });

  it('hides a column below lg in the header and the rows, with its track only from lg', () => {
    renderList({
      columns: [...columns, { key: 'ip', label: 'IP', render: () => '::1', hideBelow: 'lg' }],
    });
    const header = screen.getByRole('columnheader', { name: 'IP' });
    expect(header).toHaveClass('hidden', 'as-table:lg:block');
    const row = screen.getByRole('row', { name: 'Maria Souza' });
    expect(within(row).getByText('::1')).toHaveClass('hidden', 'as-table:lg:block');
    const tracks = (name: string) => row.style.getPropertyValue(name).split(' ').length;
    expect(tracks('--cols')).toBe(4);
    expect(tracks('--cols-lg')).toBe(5);
    expect(row).toHaveClass('as-table:lg:grid-cols-[var(--cols-lg)]');
  });
});
