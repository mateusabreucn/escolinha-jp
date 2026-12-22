import type { AttendanceMonth } from '@escolinha/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { managementUser } from '@/features/athletes/test-fixtures';
import { mockSession } from '@/test/api-mocks';
import { routes } from '@/router';
import { useFixedToday } from './justification-fixtures';
import {
  attendanceMonthView,
  mockMonth,
  mockReport,
  mockReportGroups,
  report,
  reportRow,
} from './report-fixtures';

useFixedToday();

beforeEach(() => {
  mockSession(managementUser);
  mockReportGroups();
});

/**
 * Like `renderRoutes`, but the client keeps what it read fresh for 30 s, as `main.tsx` does: with
 * the default of 0 every mount reads again and `refetchOnMount: 'always'` could not be told apart
 * from the library's own behaviour.
 */
function renderWithFreshData(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
  });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router };
}

/** Leaves the frequency screen and comes back, inside the 30 s the data stays fresh. */
async function leaveAndComeBack(
  router: ReturnType<typeof renderWithFreshData>['router'],
  to: string,
) {
  await router.navigate('/configuracoes');
  await screen.findByRole('list', { name: 'Cadastros' });
  await router.navigate(to);
}

describe('/frequencia: what is read again when the screen is opened again', () => {
  it('reads the situation of the month again, even though the answer is still fresh', async () => {
    const state: { view: AttendanceMonth } = { view: attendanceMonthView({ month: '2026-11' }) };
    const { asked } = mockMonth(() => state.view);
    mockReport();
    const { router } = renderWithFreshData('/frequencia?mes=2026-11');
    const region = await screen.findByRole('region', { name: 'Situação do mês' });
    expect(await within(region).findByText('Mês aberto')).toBeVisible();
    expect(asked).toEqual(['2026-11']);

    // Someone closed the month while this screen was away.
    state.view = attendanceMonthView({ month: '2026-11', status: 'closed' });
    await leaveAndComeBack(router, '/frequencia?mes=2026-11');

    const again = await screen.findByRole('region', { name: 'Situação do mês' });
    expect(await within(again).findByText('Mês fechado')).toBeVisible();
    expect(asked).toEqual(['2026-11', '2026-11']);
  });

  it('reads the report again, even though the answer is still fresh', async () => {
    mockMonth();
    const state = { rows: [reportRow()] };
    const { asked } = mockReport(() => report({ rows: state.rows }));
    const { router } = renderWithFreshData('/frequencia');
    const list = await screen.findByRole('table', { name: 'Frequência dos atletas' });
    expect(within(list).getAllByRole('row').slice(1)).toHaveLength(1);
    expect(asked).toHaveLength(1);

    // A roll call was taken while this screen was away.
    state.rows = [
      reportRow(),
      reportRow({
        athlete: { id: '0198c7a0-0000-7000-8000-000000000099', fullName: 'Duda Rocha' },
      }),
    ];
    await leaveAndComeBack(router, '/frequencia');

    await waitFor(() => expect(asked).toHaveLength(2));
    const again = await screen.findByRole('table', { name: 'Frequência dos atletas' });
    expect(await within(again).findByRole('row', { name: 'Duda Rocha' })).toBeVisible();
  });
});
