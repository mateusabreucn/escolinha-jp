import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Checkbox } from './checkbox';

function Wrapped({ initial = false }: { initial?: boolean }) {
  const [checked, setChecked] = useState(initial);
  return (
    <label>
      <Checkbox checked={checked} onCheckedChange={setChecked} />
      Mostrar inativos
    </label>
  );
}

describe('Checkbox', () => {
  it('toggles when the box is clicked', async () => {
    const user = userEvent.setup();
    render(<Wrapped />);
    const box = screen.getByRole('checkbox', { name: 'Mostrar inativos' });
    expect(box).not.toBeChecked();
    await user.click(box);
    expect(box).toBeChecked();
    await user.click(box);
    expect(box).not.toBeChecked();
  });

  it('toggles when its label text is clicked', async () => {
    const user = userEvent.setup();
    render(<Wrapped />);
    await user.click(screen.getByText('Mostrar inativos'));
    expect(screen.getByRole('checkbox', { name: 'Mostrar inativos' })).toBeChecked();
  });

  it('toggles from a label tied by htmlFor', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Checkbox id="so-ativos" />
        <label htmlFor="so-ativos">Só ativos</label>
      </>,
    );
    await user.click(screen.getByText('Só ativos'));
    expect(screen.getByRole('checkbox', { name: 'Só ativos' })).toBeChecked();
  });

  it('reports a boolean to onCheckedChange', async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(<Checkbox aria-label="Aceito" onCheckedChange={onCheckedChange} />);
    await user.click(screen.getByRole('checkbox', { name: 'Aceito' }));
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it('toggles from the keyboard with the space bar', async () => {
    const user = userEvent.setup();
    render(<Wrapped />);
    await user.tab();
    expect(screen.getByRole('checkbox', { name: 'Mostrar inativos' })).toHaveFocus();
    await user.keyboard(' ');
    expect(screen.getByRole('checkbox', { name: 'Mostrar inativos' })).toBeChecked();
  });

  it('supports the indeterminate state and becomes checked when clicked', async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(<Checkbox aria-label="Todos" indeterminate onCheckedChange={onCheckedChange} />);
    const box = screen.getByRole('checkbox', { name: 'Todos' });
    expect(box).toBePartiallyChecked();
    await user.click(box);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it('does not toggle when disabled, and shows the not-allowed cursor', async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(<Checkbox aria-label="Aceito" disabled onCheckedChange={onCheckedChange} />);
    const box = screen.getByRole('checkbox', { name: 'Aceito' });
    expect(box).toBeDisabled();
    expect(box).toHaveClass('disabled:cursor-not-allowed');
    await user.click(box);
    expect(onCheckedChange).not.toHaveBeenCalled();
  });

  it('is a 20 px box on touch and 16 px from md, with a 4 px radius and a pointer cursor', () => {
    render(<Checkbox aria-label="Aceito" />);
    expect(screen.getByRole('checkbox', { name: 'Aceito' })).toHaveClass(
      'size-5',
      'md:size-4',
      'rounded-sm',
      'cursor-pointer',
    );
  });

  it('is filled with Azul JP and a white check when on, and has a visible focus ring', () => {
    render(<Checkbox aria-label="Aceito" defaultChecked />);
    const box = screen.getByRole('checkbox', { name: 'Aceito' });
    expect(box).toHaveClass(
      'data-[state=checked]:bg-primary',
      'data-[state=checked]:text-primary-foreground',
      'focus-visible:outline-2',
      'focus-visible:outline-ring',
    );
  });

  it('submits its name and value with the form like a native checkbox', async () => {
    const user = userEvent.setup();
    render(
      <form aria-label="Teste">
        <Checkbox name="active" value="yes" aria-label="Ativo" />
      </form>,
    );
    await user.click(screen.getByRole('checkbox', { name: 'Ativo' }));
    const data = new FormData(screen.getByRole('form', { name: 'Teste' }));
    expect(data.get('active')).toBe('yes');
  });
});
