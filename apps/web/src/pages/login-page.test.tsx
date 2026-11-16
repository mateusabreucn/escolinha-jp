import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LoginPage } from './login-page';

describe('LoginPage', () => {
  it('shows the emblem above the heading, 80px wide', () => {
    render(<LoginPage />);
    const emblem = screen.getByRole('img', { name: 'Escolinha JP' });
    expect(emblem).toHaveAttribute('src', '/brand/emblem.webp');
    expect(emblem).toHaveAttribute('width', '80');
    const heading = screen.getByRole('heading', { name: 'Entrar' });
    expect(emblem.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
