import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Avatar, initialsOf } from './avatar';

describe('initialsOf', () => {
  it.each([
    ['Maria Souza', 'MS'],
    ['Maria Clara de Souza', 'MS'],
    ['  maria   souza ', 'MS'],
    ['Jo', 'J'],
    ['Érica Ávila', 'ÉÁ'],
    ['E\u0301rica A\u0301vila', 'ÉÁ'],
    ['😀 Souza', '😀S'],
    ['', ''],
  ])('turns %j into %j', (name, initials) => {
    expect(initialsOf(name)).toBe(initials);
  });
});

describe('Avatar', () => {
  it('shows the initials when there is no picture', () => {
    render(<Avatar src={null} name="Maria Souza" alt="Foto de Maria Souza" className="size-8" />);
    expect(screen.getByText('MS')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('shows the picture, and the initials when it does not load', () => {
    render(<Avatar src="/a" name="Maria Souza" alt="Foto de Maria Souza" className="size-8" />);
    const picture = screen.getByRole('img', { name: 'Foto de Maria Souza' });
    expect(picture).toHaveAttribute('src', '/a');
    fireEvent.error(picture);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText('MS')).toBeInTheDocument();
  });

  it('tries again with another picture', () => {
    const { rerender } = render(<Avatar src="/a" name="Maria" alt="Foto" className="size-8" />);
    fireEvent.error(screen.getByRole('img'));
    rerender(<Avatar src="/b" name="Maria" alt="Foto" className="size-8" />);
    expect(screen.getByRole('img')).toHaveAttribute('src', '/b');
  });

  it('is never squeezed by a long name beside it', () => {
    const { container } = render(<Avatar src={null} name="Maria" alt="" className="size-8" />);
    expect(container.firstChild).toHaveClass('size-8', 'shrink-0', 'rounded-full');
  });
});
