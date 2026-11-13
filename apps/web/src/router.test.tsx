import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { server } from '@/test/msw-server';
import { routes } from './router';

function renderAt(path: string) {
  server.use(
    http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
  );
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </QueryClientProvider>,
  );
}

describe('routes', () => {
  it('renders the home page with the API status at "/"', async () => {
    renderAt('/');
    expect(screen.getByRole('heading', { name: 'Início' })).toBeInTheDocument();
    expect(await screen.findByText('API: OK')).toBeInTheDocument();
  });

  it('renders a disabled login form at "/entrar"', () => {
    renderAt('/entrar');
    expect(screen.getByLabelText('E-mail')).toBeDisabled();
    expect(screen.getByLabelText('Senha')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeDisabled();
    expect(screen.getByText('Login disponível em breve')).toBeInTheDocument();
  });
});
