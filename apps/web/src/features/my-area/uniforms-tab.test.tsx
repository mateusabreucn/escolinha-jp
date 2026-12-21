import type { AthleteLoan } from '@escolinha/api-client';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { MARIA_ID, PEDRO_ID, derivedUser, maria, mockAthletes, pedro } from './test-fixtures';
import { pick } from '@/test/select';

const FIXED_NOW = new Date('2026-12-10T15:00:00.000Z');

function makeLoan(overrides: Partial<AthleteLoan> = {}): AthleteLoan {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    itemName: 'Camiseta oficial',
    variantLabel: 'M',
    quantity: 2,
    returnedQuantity: 0,
    lostQuantity: 0,
    outstandingQuantity: 2,
    note: null,
    lentAt: '2026-12-05T15:00:00.000Z',
    closedAt: null,
    ...overrides,
  };
}

function mockLoansByAthlete(loansByAthleteId: Record<string, AthleteLoan[]>) {
  server.use(
    http.get('*/api/athletes/:id/loans', ({ params }) => {
      const id = String(params.id);
      return HttpResponse.json({ items: loansByAthleteId[id] ?? [] });
    }),
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(FIXED_NOW);
  mockAthletes([maria, pedro]);
  mockSession(derivedUser([maria]));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const switcher = () => screen.findByRole('combobox', { name: 'Área' });

describe('Minha área, aba Uniformes', () => {
  it('hides the "Uniformes" tab when the athlete has no loans', async () => {
    mockLoansByAthlete({ [MARIA_ID]: [] });
    renderRoutes(`/minha-area/${MARIA_ID}`);

    expect(await screen.findByRole('heading', { level: 1, name: 'Maria Souza' })).toBeVisible();
    expect(screen.getByRole('tab', { name: /^Agenda/ })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Dados' })).toBeVisible();
    expect(screen.queryByRole('tab', { name: 'Uniformes' })).not.toBeInTheDocument();
  });

  it('shows the "Uniformes" tab when the athlete has loans and opens it via ?aba=uniformes', async () => {
    mockLoansByAthlete({
      [MARIA_ID]: [makeLoan({ note: 'Uso em competições' })],
    });
    const { router } = renderRoutes(`/minha-area/${MARIA_ID}`);

    const tab = await screen.findByRole('tab', { name: 'Uniformes' });
    expect(tab).toBeVisible();

    await userEvent.click(tab);

    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(router.state.location.search).toBe('?aba=uniformes');
    const panel = await screen.findByRole('tabpanel', { name: 'Uniformes' });
    expect(panel).toHaveTextContent('Camiseta oficial');
    expect(panel).toHaveTextContent('Tamanho: M');
    expect(panel).toHaveTextContent('2 un.');
    expect(panel).toHaveTextContent('05/12/2026');
    expect(panel).toHaveTextContent('há 5 dias');
    expect(panel).toHaveTextContent('Uso em competições');
  });

  it('shows the "Uniformes" tab when the athlete only has closed loans', async () => {
    mockLoansByAthlete({
      [MARIA_ID]: [
        makeLoan({
          id: '22222222-2222-4222-8222-222222222222',
          itemName: 'Short de treino',
          variantLabel: 'P',
          quantity: 1,
          returnedQuantity: 1,
          lostQuantity: 0,
          outstandingQuantity: 0,
          lentAt: '2026-11-10T15:00:00.000Z',
          closedAt: '2026-11-25T15:00:00.000Z',
        }),
      ],
    });

    renderRoutes(`/minha-area/${MARIA_ID}?aba=uniformes`);

    const tab = await screen.findByRole('tab', { name: 'Uniformes' });
    expect(tab).toHaveAttribute('aria-selected', 'true');
    const panel = await screen.findByRole('tabpanel', { name: 'Uniformes' });
    expect(panel).toHaveTextContent('Short de treino');
    expect(panel).toHaveTextContent('Tamanho: P');
    expect(panel).toHaveTextContent('Devolvido');
    expect(panel).toHaveTextContent('25/11/2026');
  });

  it('lists open loans first with delivery details and "há N dias", then closed loans with return or loss state, read-only', async () => {
    const closedReturned = makeLoan({
      id: '33333333-3333-4333-8333-333333333333',
      itemName: 'Regata treino',
      variantLabel: 'P',
      quantity: 1,
      returnedQuantity: 1,
      lostQuantity: 0,
      outstandingQuantity: 0,
      lentAt: '2026-11-01T15:00:00.000Z',
      closedAt: '2026-11-20T15:00:00.000Z',
    });
    const closedLost = makeLoan({
      id: '44444444-4444-4444-8444-444444444444',
      itemName: 'Meião azul',
      variantLabel: 'Único',
      quantity: 1,
      returnedQuantity: 0,
      lostQuantity: 1,
      outstandingQuantity: 0,
      lentAt: '2026-10-15T15:00:00.000Z',
      closedAt: '2026-11-05T15:00:00.000Z',
    });
    const closedMixed = makeLoan({
      id: '55555555-5555-4555-8555-555555555555',
      itemName: 'Bermuda oficial',
      variantLabel: 'G',
      quantity: 2,
      returnedQuantity: 1,
      lostQuantity: 1,
      outstandingQuantity: 0,
      lentAt: '2026-10-01T15:00:00.000Z',
      closedAt: '2026-11-10T15:00:00.000Z',
    });
    const openToday = makeLoan({
      id: '66666666-6666-4666-8666-666666666666',
      itemName: 'Jaqueta oficial',
      variantLabel: 'M',
      quantity: 1,
      returnedQuantity: 0,
      lostQuantity: 0,
      outstandingQuantity: 1,
      lentAt: '2026-12-10T12:00:00.000Z',
      closedAt: null,
    });
    const openPartial = makeLoan({
      id: '77777777-7777-4777-8777-777777777777',
      itemName: 'Camiseta oficial',
      variantLabel: 'M',
      quantity: 3,
      returnedQuantity: 1,
      lostQuantity: 0,
      outstandingQuantity: 2,
      lentAt: '2026-12-09T15:00:00.000Z',
      closedAt: null,
    });

    // Intentionally return closed loans first to prove the UI always places open loans first.
    mockLoansByAthlete({
      [MARIA_ID]: [closedReturned, closedLost, closedMixed, openToday, openPartial],
    });

    renderRoutes(`/minha-area/${MARIA_ID}?aba=uniformes`);

    const panel = await screen.findByRole('tabpanel', { name: 'Uniformes' });
    const openHeading = within(panel).getByRole('heading', { name: 'Em aberto' });
    const closedHeading = within(panel).getByRole('heading', { name: 'Encerrados' });
    expect(
      openHeading.compareDocumentPosition(closedHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const openRegion = within(panel).getByRole('region', { name: 'Em aberto' });
    expect(openRegion).toHaveTextContent('Jaqueta oficial');
    expect(openRegion).toHaveTextContent('10/12/2026');
    expect(openRegion).toHaveTextContent('hoje');
    expect(openRegion).toHaveTextContent('Camiseta oficial');
    expect(openRegion).toHaveTextContent('devolvidos 1 de 3');
    expect(openRegion).toHaveTextContent('09/12/2026');
    expect(openRegion).toHaveTextContent('há 1 dia');
    expect(openRegion).not.toHaveTextContent('Regata treino');
    expect(openRegion).not.toHaveTextContent('Meião azul');
    expect(openRegion).not.toHaveTextContent('Bermuda oficial');

    const closedRegion = within(panel).getByRole('region', { name: 'Encerrados' });
    expect(closedRegion).toHaveTextContent('Regata treino');
    expect(closedRegion).toHaveTextContent('Devolvido');
    expect(closedRegion).toHaveTextContent('Meião azul');
    expect(closedRegion).toHaveTextContent('Perdido');
    expect(closedRegion).toHaveTextContent('Bermuda oficial');
    expect(closedRegion).toHaveTextContent('Encerrado');
    expect(closedRegion).toHaveTextContent('devolvidos 1 de 2 · perdidos 1');
    expect(closedRegion).not.toHaveTextContent('Jaqueta oficial');
    expect(closedRegion).not.toHaveTextContent('Camiseta oficial');

    // Read-only: no action buttons anywhere inside the tabpanel.
    expect(within(panel).queryByRole('button')).not.toBeInTheDocument();
  });

  it('follows the context switcher between athletes with different loans and hides the tab when the new athlete has none', async () => {
    mockSession(derivedUser([maria, pedro]));
    mockLoansByAthlete({
      [MARIA_ID]: [makeLoan({ itemName: 'Camiseta da Maria', variantLabel: 'P' })],
      [PEDRO_ID]: [
        makeLoan({
          id: '88888888-8888-4888-8888-888888888888',
          itemName: 'Camiseta do Pedro',
          variantLabel: 'G',
        }),
      ],
    });

    renderRoutes(`/minha-area/${MARIA_ID}?aba=uniformes`);

    const panel = await screen.findByRole('tabpanel', { name: 'Uniformes' });
    expect(panel).toHaveTextContent('Camiseta da Maria');
    expect(panel).not.toHaveTextContent('Camiseta do Pedro');

    await pick(userEvent, await switcher(), PEDRO_ID);

    const pedroPanel = await screen.findByRole('tabpanel', { name: 'Uniformes' });
    await waitFor(() => expect(pedroPanel).toHaveTextContent('Camiseta do Pedro'));
    expect(pedroPanel).not.toHaveTextContent('Camiseta da Maria');

    // Now switch back after Maria has no loans: tab disappears and falls back cleanly.
    mockLoansByAthlete({ [MARIA_ID]: [], [PEDRO_ID]: [] });
    await pick(userEvent, await switcher(), MARIA_ID);

    expect(await screen.findByRole('heading', { level: 1, name: 'Maria Souza' })).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByRole('tab', { name: 'Uniformes' })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('tab', { name: 'Dados' })).toHaveAttribute('aria-selected', 'true');
  });

  it('handles direct navigation to ?aba=uniformes cleanly when the athlete has no loans', async () => {
    mockLoansByAthlete({ [MARIA_ID]: [] });
    renderRoutes(`/minha-area/${MARIA_ID}?aba=uniformes`);

    expect(await screen.findByRole('heading', { level: 1, name: 'Maria Souza' })).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByRole('tab', { name: 'Uniformes' })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('tab', { name: 'Dados' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows a pt-BR loading state while loans are loading on ?aba=uniformes', async () => {
    let resolveLoans: (() => void) | undefined;
    server.use(
      http.get('*/api/athletes/:id/loans', async () => {
        await new Promise<void>((resolve) => {
          resolveLoans = resolve;
        });
        return HttpResponse.json({ items: [makeLoan()] });
      }),
    );

    renderRoutes(`/minha-area/${MARIA_ID}?aba=uniformes`);

    const panel = await screen.findByRole('tabpanel', { name: 'Uniformes' });
    expect(within(panel).getByRole('status')).toHaveTextContent('Carregando…');

    resolveLoans?.();

    expect(await within(panel).findByText('Camiseta oficial')).toBeVisible();
  });

  it('shows a pt-BR error state with "Tentar novamente" and recovers on retry', async () => {
    let attempts = 0;
    server.use(
      http.get('*/api/athletes/:id/loans', () => {
        attempts += 1;
        if (attempts === 1) {
          return HttpResponse.json(errorBody('internal', 'Internal error'), { status: 500 });
        }
        return HttpResponse.json({ items: [makeLoan()] });
      }),
    );

    renderRoutes(`/minha-area/${MARIA_ID}?aba=uniformes`);

    const panel = await screen.findByRole('tabpanel', { name: 'Uniformes' });
    const alert = await within(panel).findByRole('alert');
    expect(alert).toHaveTextContent('Não foi possível carregar os uniformes emprestados.');
    expect(alert).not.toHaveTextContent('500');

    await userEvent.click(within(panel).getByRole('button', { name: 'Tentar novamente' }));

    expect(await within(panel).findByText('Camiseta oficial')).toBeVisible();
    expect(attempts).toBe(2);
  });

  it('shows a pt-BR permission error when GET /athletes/:id/loans returns 403', async () => {
    server.use(
      http.get('*/api/athletes/:id/loans', () =>
        HttpResponse.json(errorBody('forbidden', 'Forbidden'), { status: 403 }),
      ),
    );

    renderRoutes(`/minha-area/${MARIA_ID}?aba=uniformes`);

    const panel = await screen.findByRole('tabpanel', { name: 'Uniformes' });
    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      'Você não tem permissão para ver isto.',
    );
  });

  it('issues no requests to /api/inventory/* or /api/loans and displays no stock data', async () => {
    const requestedPaths: string[] = [];
    const onRequest = ({ request }: { request: Request }) => {
      requestedPaths.push(new URL(request.url).pathname);
    };
    server.events.on('request:start', onRequest);

    try {
      mockLoansByAthlete({ [MARIA_ID]: [makeLoan()] });
      renderRoutes(`/minha-area/${MARIA_ID}?aba=uniformes`);

      const panel = await screen.findByRole('tabpanel', { name: 'Uniformes' });
      expect(await within(panel).findByText('Camiseta oficial')).toBeVisible();

      expect(requestedPaths).toContain(`/api/athletes/${MARIA_ID}/loans`);
      expect(
        requestedPaths.filter((path) => path.startsWith('/api/inventory') || path === '/api/loans'),
      ).toEqual([]);
      expect(panel).not.toHaveTextContent(/estoque/i);
      expect(panel).not.toHaveTextContent(/mínim/i);
    } finally {
      server.events.removeListener('request:start', onRequest);
    }
  });

  it('uses the Rio Verde calendar day across the UTC midnight boundary', async () => {
    mockLoansByAthlete({
      [MARIA_ID]: [
        makeLoan({
          id: '99999999-9999-4999-8999-999999999999',
          itemName: 'Calção oficial',
          variantLabel: 'M',
          quantity: 1,
          outstandingQuantity: 1,
          // 02:00 UTC on 2026-12-10 is 23:00 on 2026-12-09 in America/Sao_Paulo (UTC-3).
          lentAt: '2026-12-10T02:00:00.000Z',
        }),
      ],
    });

    renderRoutes(`/minha-area/${MARIA_ID}?aba=uniformes`);

    const panel = await screen.findByRole('tabpanel', { name: 'Uniformes' });
    expect(panel).toHaveTextContent('Calção oficial');
    expect(panel).toHaveTextContent('Entregue em 09/12/2026 · há 1 dia');
    expect(panel).not.toHaveTextContent('10/12/2026');
  });

  it('hides the "Uniformes" tab on the default view when the loans request fails', async () => {
    let loansRequested = false;
    server.use(
      http.get('*/api/athletes/:id/loans', () => {
        loansRequested = true;
        return HttpResponse.json(errorBody('internal', 'Internal error'), { status: 500 });
      }),
    );

    renderRoutes(`/minha-area/${MARIA_ID}`);

    expect(await screen.findByRole('heading', { level: 1, name: 'Maria Souza' })).toBeVisible();
    await waitFor(() => expect(loansRequested).toBe(true));
    expect(screen.queryByRole('tab', { name: 'Uniformes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps ?aba=treinos redirecting to ?aba=agenda even when the athlete has uniform loans', async () => {
    mockLoansByAthlete({ [MARIA_ID]: [makeLoan()] });
    const { router } = renderRoutes(`/minha-area/${MARIA_ID}?aba=treinos`);

    expect(await screen.findByRole('tab', { name: /^Agenda/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(router.state.location.search).toBe('?aba=agenda');
    expect(await screen.findByRole('tab', { name: 'Uniformes' })).toBeVisible();
  });
});
