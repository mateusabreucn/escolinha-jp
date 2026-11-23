import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LoginPage } from './login-page';

describe('LoginPage', () => {
  it('shows the original shield above the heading at its 1:1 ratio', () => {
    render(<LoginPage />);
    const shield = screen.getByRole('img', { name: 'Escolinha JP' });
    expect(shield).toHaveAttribute('src', '/brand/shield.svg');
    expect(shield).toHaveAttribute('width', '96');
    expect(shield).toHaveAttribute('height', '96');
    const heading = screen.getByRole('heading', { name: 'Entrar' });
    expect(shield.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
