import { panelPairs } from '@escolinha/design-tokens/panel-pairs';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Input } from './input';

function Controlled({ initial = '', disabled }: { initial?: string; disabled?: boolean }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="busca">Buscar</label>
      <Input
        id="busca"
        type="search"
        disabled={disabled}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onClear={() => setValue('')}
      />
    </>
  );
}

describe('Input', () => {
  it('is 44 px high below md and 36 px from md, with an 8 px radius and a hairline border', () => {
    render(<Input aria-label="Nome" />);
    expect(screen.getByRole('textbox', { name: 'Nome' })).toHaveClass(
      'min-h-11',
      'md:min-h-control',
      'rounded-md',
      'border',
      'border-border',
    );
  });

  it('keeps the text vertically centred: no vertical padding, the height comes from min-h', () => {
    render(<Input aria-label="Nome" />);
    const classes = screen.getByRole('textbox', { name: 'Nome' }).className.split(' ');
    expect(classes.filter((name) => /^(p|py|pt|pb)-/.test(name))).toEqual([]);
  });

  it('shows the focus ring and 16 px text on phones, 14 px from md', () => {
    render(<Input aria-label="Nome" />);
    expect(screen.getByRole('textbox', { name: 'Nome' })).toHaveClass(
      'focus-visible:outline-2',
      'focus-visible:outline-ring',
      'text-base',
      'md:text-sm',
    );
  });

  it('shows no clear button when onClear is not set', () => {
    render(<Input aria-label="Nome" defaultValue="Ana" />);
    expect(screen.queryByRole('button', { name: 'Limpar' })).not.toBeInTheDocument();
  });

  it('uses the token pairs that the contrast test checks', () => {
    const names = panelPairs.map((pair) => pair.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'input-text',
        'input-placeholder',
        'input-clear',
        'input-clear-hover',
      ]),
    );
    render(<Input aria-label="Nome" />);
    expect(screen.getByRole('textbox', { name: 'Nome' })).toHaveClass(
      'bg-background',
      'text-foreground',
      'placeholder:text-muted-foreground',
    );
  });
});

describe('Input clear button', () => {
  it('is visible while the field has text, named "Limpar", with a pointer cursor', () => {
    render(<Controlled initial="Ana" />);
    const clear = screen.getByRole('button', { name: 'Limpar' });
    expect(clear).toBeVisible();
    expect(clear).toHaveClass('cursor-pointer');
  });

  it('is a 44 px target on touch and a 24 px target from md', () => {
    render(<Controlled initial="Ana" />);
    expect(screen.getByRole('button', { name: 'Limpar' })).toHaveClass('size-11', 'md:size-6');
  });

  it('is not a submit button, so it never submits the filter form', () => {
    render(<Controlled initial="Ana" />);
    expect(screen.getByRole('button', { name: 'Limpar' })).toHaveAttribute('type', 'button');
  });

  it('is hidden while the field is empty', () => {
    render(<Controlled />);
    expect(screen.queryByRole('button', { name: 'Limpar' })).not.toBeInTheDocument();
  });

  it('is hidden while the field is disabled', () => {
    render(<Controlled initial="Ana" disabled />);
    expect(screen.queryByRole('button', { name: 'Limpar' })).not.toBeInTheDocument();
  });

  it('appears when the user types and disappears when the text is deleted', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    await user.type(screen.getByRole('searchbox', { name: 'Buscar' }), 'a');
    expect(screen.getByRole('button', { name: 'Limpar' })).toBeVisible();
    await user.clear(screen.getByRole('searchbox', { name: 'Buscar' }));
    expect(screen.queryByRole('button', { name: 'Limpar' })).not.toBeInTheDocument();
  });

  it('clears the text and returns the focus to the field when clicked', async () => {
    const user = userEvent.setup();
    render(<Controlled initial="Ana" />);
    await user.click(screen.getByRole('button', { name: 'Limpar' }));
    const field = screen.getByRole('searchbox', { name: 'Buscar' });
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Limpar' })).not.toBeInTheDocument();
  });

  it('calls onClear once per click', async () => {
    const user = userEvent.setup();
    const onClear = vi.fn();
    render(<Input aria-label="Nome" value="Ana" onChange={() => {}} onClear={onClear} />);
    await user.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('also works on an uncontrolled field', async () => {
    const user = userEvent.setup();
    render(<Input aria-label="Nome" defaultValue="Ana" onClear={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(screen.getByRole('textbox', { name: 'Nome' })).toHaveValue('');
    expect(screen.getByRole('textbox', { name: 'Nome' })).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Limpar' })).not.toBeInTheDocument();
  });

  it('leaves room for the button so the text never runs under it', () => {
    render(<Controlled initial="Ana" />);
    expect(screen.getByRole('searchbox', { name: 'Buscar' })).toHaveClass('pr-11', 'md:pr-8');
  });
});
