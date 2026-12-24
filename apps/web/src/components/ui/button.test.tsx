import { buttonVariantPairs } from '@escolinha/design-tokens/panel-pairs';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './button';

const variants = ['primary', 'secondary', 'ghost', 'danger', 'link'] as const;

describe('Button variants', () => {
  it.each(variants)('%s is a button named by its label, with a pointer cursor', (variant) => {
    render(<Button variant={variant}>Salvar</Button>);
    const button = screen.getByRole('button', { name: 'Salvar' });
    expect(button).toHaveClass('cursor-pointer');
    expect(button).not.toHaveClass('underline');
  });

  it.each(variants)('%s uses the token pair that the contrast test checks', (variant) => {
    render(<Button variant={variant}>Salvar</Button>);
    const button = screen.getByRole('button', { name: 'Salvar' });
    const pair = buttonVariantPairs[variant];
    expect(button).toHaveClass(`text-${pair.text}`, `hover:bg-${pair.hoverSurface}`);
    if (pair.filled) expect(button).toHaveClass(`bg-${pair.surface}`);
  });

  it('is the primary variant by default', () => {
    render(<Button>Salvar</Button>);
    expect(screen.getByRole('button', { name: 'Salvar' })).toHaveClass(
      'bg-primary',
      'text-primary-foreground',
    );
  });

  it('shows no underline on the link variant, even on hover', () => {
    render(<Button variant="link">Esqueci minha senha</Button>);
    const button = screen.getByRole('button', { name: 'Esqueci minha senha' });
    expect(button).not.toHaveClass('underline', 'hover:underline');
    expect(button).toHaveClass('text-link');
  });
});

describe('Button sizes', () => {
  it('flush is `sm` with its text on the edge of the column, and wraps instead of leaving it', () => {
    render(
      <Button variant="link" size="flush">
        Ver o treino
      </Button>,
    );
    expect(screen.getByRole('button')).toHaveClass(
      'min-h-11',
      'md:min-h-control-sm',
      'px-3',
      '-mx-3',
      'shrink',
      'max-w-[calc(100%+1.5rem)]',
    );
    expect(screen.getByRole('button')).not.toHaveClass('shrink-0');
  });

  it('default is 44 px high below md and 36 px from md, 16 px text then 14 px', () => {
    render(<Button>Salvar</Button>);
    expect(screen.getByRole('button')).toHaveClass('min-h-11', 'md:min-h-control');
    expect(screen.getByRole('button')).toHaveClass('text-base', 'md:text-sm');
  });

  it('sm is 44 px high below md and 32 px from md', () => {
    render(<Button size="sm">Editar</Button>);
    expect(screen.getByRole('button')).toHaveClass('min-h-11', 'md:min-h-control-sm');
  });

  it('uses the 8 px control radius and a visible focus ring', () => {
    render(<Button>Salvar</Button>);
    expect(screen.getByRole('button')).toHaveClass(
      'rounded-md',
      'focus-visible:outline-2',
      'focus-visible:outline-ring',
    );
  });
});

describe('Button states', () => {
  it('disabled is not clickable and shows the not-allowed cursor', async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Salvar
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Salvar' });
    expect(button).toBeDisabled();
    expect(button).toHaveClass('disabled:cursor-not-allowed');
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('loading disables the button, marks it busy and keeps the label in place', () => {
    render(<Button loading>Salvar</Button>);
    const button = screen.getByRole('button', { name: 'Salvar' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    // The label stays in the layout, transparent but still named, so the width holds.
    expect(screen.getByText('Salvar')).toHaveClass('text-transparent');
    expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('a button that is not loading is not busy and its label is visible', () => {
    render(<Button>Salvar</Button>);
    expect(screen.getByRole('button')).not.toHaveAttribute('aria-busy');
    expect(screen.getByRole('button').querySelector('svg')).toBeNull();
  });

  it('loading does not fire the click handler', async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Salvar
      </Button>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('renders a link with the button look through asChild', () => {
    render(
      <Button asChild variant="link">
        <a href="/entrar">Entrar</a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'Entrar' });
    expect(link).toHaveAttribute('href', '/entrar');
    expect(link).toHaveClass('cursor-pointer', 'text-link');
  });
});
