import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { server } from '@/test/msw-server';
import { ApiStatus } from './api-status';

function renderStatus() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ApiStatus />
    </QueryClientProvider>,
  );
}

describe('ApiStatus', () => {
  it('shows "API: OK" when the health endpoint reports ok', async () => {
    server.use(
      http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
    );
    renderStatus();
    expect(await screen.findByText('API: OK')).toBeInTheDocument();
  });

  it('shows "API: indisponível" on a 503 response', async () => {
    server.use(
      http.get('*/api/health', () =>
        HttpResponse.json({ status: 'error', db: 'error', version: 'x' }, { status: 503 }),
      ),
    );
    renderStatus();
    expect(await screen.findByText('API: indisponível')).toBeInTheDocument();
  });

  it('shows "API: indisponível" on a network error', async () => {
    server.use(http.get('*/api/health', () => HttpResponse.error()));
    renderStatus();
    expect(await screen.findByText('API: indisponível')).toBeInTheDocument();
  });
});
