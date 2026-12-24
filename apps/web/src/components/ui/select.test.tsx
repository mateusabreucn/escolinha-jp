import { panelPairs } from '@escolinha/design-tokens/panel-pairs';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Dialog } from './dialog';
import { Label } from './label';
import { Select } from './select';

function Groups(props: Partial<React.ComponentProps<typeof Select>>) {
  return (
    <>
      <Label htmlFor="grupo">Grupo</Label>
      <Select id="grupo" {...props}>
        <option value="">Todos os grupos</option>
        <option value="sub14">Sub-14</option>
        <option value="sub16">Sub-16</option>
        <option value="adulto">Adulto</option>
      </Select>
    </>
  );
}

function Controlled({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return <Groups value={value} onChange={(event) => setValue(event.target.value)} />;
}

const trigger = () => screen.getByRole('combobox', { name: 'Grupo' });

describe('Select: the closed field', () => {
  it('is a combobox named by its label, showing the selected option text', () => {
    render(<Controlled initial="sub16" />);
    expect(trigger()).toHaveTextContent(/^Sub-16$/);
    expect(screen.getByLabelText('Grupo')).toBe(trigger());
  });

  it('shows the text of the empty option when nothing is chosen', () => {
    render(<Controlled />);
    expect(trigger()).toHaveTextContent(/^Todos os grupos$/);
  });

  it('is 44 px high below md and 36 px from md, with an 8 px radius and a hairline border', () => {
    render(<Controlled />);
    expect(trigger()).toHaveClass(
      'min-h-11',
      'md:min-h-control',
      'rounded-md',
      'border',
      'border-border',
    );
  });

  it('has equal 12 px horizontal padding and no vertical padding, so the text is centred', () => {
    render(<Controlled />);
    const classes = trigger().className.split(' ');
    expect(classes).toContain('px-3');
    expect(classes.filter((name) => /^(p|pl|pr|py|pt|pb)-/.test(name))).toEqual([]);
  });

  it('keeps the chevron inside the padding, away from the border', () => {
    render(<Controlled />);
    const chevron = trigger().querySelector('svg');
    expect(chevron).toHaveAttribute('aria-hidden', 'true');
    expect(chevron).toHaveClass('shrink-0');
  });

  it('shows 16 px text on phones, 14 px from md, and the focus ring', () => {
    render(<Controlled />);
    expect(trigger()).toHaveClass(
      'text-base',
      'md:text-sm',
      'focus-visible:outline-2',
      'focus-visible:outline-ring',
    );
  });

  it('uses the token pairs that the contrast test checks', () => {
    const names = panelPairs.map((pair) => pair.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'select-text',
        'select-chevron',
        'select-option-hover',
        'select-check',
        'select-check-on-hover',
      ]),
    );
  });
});

describe('Select: the open list', () => {
  it('opens on click as a listbox below the field with every option', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    const field = trigger();
    await user.click(field);
    const list = await screen.findByRole('listbox');
    expect(field).toHaveAttribute('aria-expanded', 'true');
    expect(
      within(list)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Todos os grupos', 'Sub-14', 'Sub-16', 'Adulto']);
  });

  it('marks the selected option as selected and with a check', async () => {
    const user = userEvent.setup();
    render(<Controlled initial="sub16" />);
    await user.click(trigger());
    const selected = await screen.findByRole('option', { name: 'Sub-16' });
    expect(selected).toHaveAttribute('aria-selected', 'true');
    expect(selected.querySelector('svg')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Sub-14' }).querySelector('svg')).toBeNull();
  });

  it('styles the list as a popover: 8 px radius, hairline border, shadow, scroll, muted hover', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    await user.click(trigger());
    const list = await screen.findByRole('listbox');
    const popover = list.closest('[data-slot="select-content"]');
    expect(popover).toHaveClass(
      'rounded-md',
      'border',
      'border-border',
      'surface-raised',
      'shadow-md',
    );
    expect(popover?.className).toMatch(/max-h-/);
    expect(screen.getByRole('option', { name: 'Sub-14' })).toHaveClass('data-highlighted:bg-muted');
  });

  it('keeps 44 px option rows on phones and compact rows from md', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    await user.click(trigger());
    for (const option of await screen.findAllByRole('option')) {
      expect(option).toHaveClass('min-h-11', 'md:min-h-8');
    }
  });

  it('selects an option by click, closes, and reports the value like a native select', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<(value: string) => void>();
    render(<Groups defaultValue="" onChange={(event) => onChange(event.target.value)} />);
    await user.click(trigger());
    await user.click(await screen.findByRole('option', { name: 'Sub-14' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('sub14');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(trigger()).toHaveTextContent(/^Sub-14$/);
    expect(trigger()).toHaveFocus();
  });

  it('reports an empty string for the empty option, never an internal marker', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<(value: string) => void>();
    render(<Groups defaultValue="sub14" onChange={(event) => onChange(event.target.value)} />);
    await user.click(trigger());
    await user.click(await screen.findByRole('option', { name: 'Todos os grupos' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('');
    expect(trigger()).toHaveValue('');
  });

  it('closes on Escape and keeps the selected value', async () => {
    const user = userEvent.setup();
    render(<Controlled initial="sub14" />);
    await user.click(trigger());
    await screen.findByRole('listbox');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(trigger()).toHaveTextContent(/^Sub-14$/);
    expect(trigger()).toHaveFocus();
  });

  it('closes on an outside click without changing the value', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Controlled initial="sub14" />
        <button type="button">Fora</button>
      </>,
    );
    await user.click(trigger());
    await screen.findByRole('listbox');
    await user.click(document.documentElement);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(trigger()).toHaveTextContent(/^Sub-14$/);
  });

  it('groups options under a heading when the children use optgroup', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Label htmlFor="prova">Prova</Label>
        <Select id="prova" defaultValue="">
          <option value="">Escolha</option>
          <optgroup label="Provas do atleta">
            <option value="100m">100 m</option>
          </optgroup>
          <optgroup label="Outras provas">
            <option value="200m">200 m</option>
          </optgroup>
        </Select>
      </>,
    );
    await user.click(screen.getByRole('combobox', { name: 'Prova' }));
    const list = await screen.findByRole('listbox');
    expect(within(list).getByText('Provas do atleta')).toBeInTheDocument();
    expect(within(list).getByText('Outras provas')).toBeInTheDocument();
    expect(within(list).getByRole('option', { name: '200 m' })).toBeInTheDocument();
  });
});

describe('Select: keyboard', () => {
  it('opens with ArrowDown, Enter or Space, focusing the selected option', async () => {
    const user = userEvent.setup();
    render(<Controlled initial="sub16" />);
    trigger().focus();
    await user.keyboard('{ArrowDown}');
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Sub-16' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.keyboard(' ');
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
  });

  it('moves with the arrows and selects with Enter', async () => {
    const user = userEvent.setup();
    render(<Controlled initial="sub14" />);
    trigger().focus();
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(trigger()).toHaveTextContent(/^Sub-16$/);
  });

  it('selects with Space', async () => {
    const user = userEvent.setup();
    render(<Controlled initial="sub14" />);
    trigger().focus();
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{ArrowUp}');
    await user.keyboard(' ');
    expect(trigger()).toHaveTextContent(/^Todos os grupos$/);
  });

  it('jumps to the first and last option with Home and End', async () => {
    const user = userEvent.setup();
    render(<Controlled initial="sub14" />);
    trigger().focus();
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{End}');
    expect(screen.getByRole('option', { name: 'Adulto' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('option', { name: 'Todos os grupos' })).toHaveFocus();
    await user.keyboard('{End}{Enter}');
    expect(trigger()).toHaveTextContent(/^Adulto$/);
  });

  it('jumps to an option by typing its first letters (type-ahead) while the list is open', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    trigger().focus();
    await user.keyboard('{ArrowDown}');
    await user.keyboard('ad');
    expect(screen.getByRole('option', { name: 'Adulto' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(trigger()).toHaveTextContent(/^Adulto$/);
  });

  it('changes the value by typing on the closed field', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    trigger().focus();
    await user.keyboard('Sub-16');
    expect(trigger()).toHaveTextContent(/^Sub-16$/);
  });

  it('lets Tab leave the field to the next control', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Controlled />
        <button type="button">Depois</button>
      </>,
    );
    trigger().focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Depois' })).toHaveFocus();
  });
});

describe('Select: disabled and error states', () => {
  it('does not open when disabled and says so', async () => {
    const user = userEvent.setup();
    render(<Groups disabled defaultValue="sub14" />);
    expect(trigger()).toBeDisabled();
    await user.click(trigger());
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(trigger()).toHaveClass('disabled:cursor-not-allowed', 'disabled:opacity-50');
  });

  it('cannot choose a disabled option', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<(value: string) => void>();
    render(
      <>
        <Label htmlFor="g">Grupo</Label>
        <Select id="g" defaultValue="" onChange={(event) => onChange(event.target.value)}>
          <option value="">Escolha</option>
          <option value="a" disabled>
            Arquivado
          </option>
        </Select>
      </>,
    );
    await user.click(trigger());
    await user.click(await screen.findByRole('option', { name: 'Arquivado' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('option', { name: 'Arquivado' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('marks the field invalid with a danger border and keeps the description link', () => {
    render(
      <>
        <Groups aria-invalid="true" aria-describedby="erro" />
        <p id="erro">Escolha um grupo.</p>
      </>,
    );
    expect(trigger()).toBeInvalid();
    expect(trigger()).toHaveAccessibleDescription('Escolha um grupo.');
    expect(trigger()).toHaveClass('aria-invalid:border-danger');
  });
});

describe('Select: native forms', () => {
  function Form({ onSubmit }: { onSubmit: (data: FormData) => void }) {
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(new FormData(event.currentTarget));
        }}
      >
        <Groups name="group" defaultValue="sub14" />
        <button type="submit">Enviar</button>
      </form>
    );
  }

  it('submits the chosen value under its name', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(value?: unknown) => void>();
    render(<Form onSubmit={(data) => onSubmit(data.get('group'))} />);
    await user.click(trigger());
    await user.click(await screen.findByRole('option', { name: 'Adulto' }));
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith('adulto');
  });

  it('submits an empty string for the empty option', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(value?: unknown) => void>();
    render(<Form onSubmit={(data) => onSubmit(data.get('group'))} />);
    await user.click(trigger());
    await user.click(await screen.findByRole('option', { name: 'Todos os grupos' }));
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith('');
  });

  it('submits nothing when disabled, like a native select', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(value?: unknown) => void>();
    render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(new FormData(event.currentTarget).has('group'));
        }}
      >
        <Groups name="group" defaultValue="sub14" disabled />
        <button type="submit">Enviar</button>
      </form>,
    );
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('does not submit the form when the list opens or an option is chosen with Enter', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(value?: unknown) => void>();
    render(<Form onSubmit={() => onSubmit()} />);
    trigger().focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('listbox');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('Select: inside a Dialog', () => {
  function InDialog({ onClose }: { onClose: () => void }) {
    return (
      <Dialog title="Novo treino" onClose={onClose}>
        <Controlled />
        <button type="button">Salvar</button>
      </Dialog>
    );
  }

  it('renders the list inside the dialog, so the modal stays one unit for screen readers', async () => {
    const user = userEvent.setup();
    render(<InDialog onClose={() => undefined} />);
    await user.click(trigger());
    const list = await screen.findByRole('listbox');
    expect(screen.getByRole('dialog', { name: 'Novo treino' })).toContainElement(list);
  });

  it('lets the user pick an option and leaves the dialog open', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<InDialog onClose={onClose} />);
    await user.click(trigger());
    await user.click(await screen.findByRole('option', { name: 'Sub-16' }));
    expect(trigger()).toHaveTextContent(/^Sub-16$/);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Novo treino' })).toBeInTheDocument();
  });

  it('closes only the list on the first Escape and the dialog on the second', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<InDialog onClose={onClose} />);
    await user.click(trigger());
    await screen.findByRole('listbox');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the focus on the chosen option, then on the field, when the list closes', async () => {
    const user = userEvent.setup();
    render(<InDialog onClose={() => undefined} />);
    await user.click(trigger());
    expect(await screen.findByRole('option', { name: 'Todos os grupos' })).toHaveFocus();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(trigger()).toHaveFocus();
  });
});
