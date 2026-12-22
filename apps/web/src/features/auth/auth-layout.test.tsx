import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockNoSession } from '@/test/api-mocks';
import { renderRoutes } from '@/test/render-routes';

const FOUNDATION = 'Escolinha de Atletismo e Fundação Social JP';

describe('AuthLayout', () => {
  beforeEach(() => mockNoSession());

  it.each([
    ['/entrar', 'Entrar'],
    ['/esqueci-a-senha', 'Esqueci minha senha'],
    ['/convite#token=t', 'Criar senha'],
    ['/redefinir-senha#token=t', 'Redefinir senha'],
  ])('%s has the brand band beside the form', async (path, title) => {
    renderRoutes(path);
    const heading = await screen.findByRole('heading', { level: 1, name: title });
    expect(within(screen.getByRole('main')).getByRole('heading', { level: 1 })).toBe(heading);
    const band = screen.getByRole('banner');
    expect(band).toHaveClass('bg-surface-inverse');
    expect(within(band).getByRole('img', { name: 'Escolinha JP' })).toBeInTheDocument();
    expect(within(band).getByText(FOUNDATION)).toBeInTheDocument();
  });
});
