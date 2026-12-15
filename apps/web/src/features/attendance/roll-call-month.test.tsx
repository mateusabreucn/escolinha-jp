import type { AttendanceMonth } from '@escolinha/api-client';
import { onlineManager } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installUnauthorizedHandler } from '@/features/auth/unauthorized-handler';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ROLL_CALL_PATH,
  SERVER_NOW,
  NEVER_ANSWERS,
  apiError,
  comeBackOnline,
  goOffline,
  mockMonth,
  mockRollCall,
  monthView,
  reopenedMonth,
  useDeviceClock,
} from './test-fixtures';

useDeviceClock();
beforeEach(() => onlineManager.setOnline(true));

const CLOSED = 'Mês fechado';
const CLOSED_MESSAGE = 'O mês 12/2026 está fechado para alterações.';
const TEN_MINUTES = 10 * 60_000;

function openScreen() {
  const rendered = renderRoutes(ROLL_CALL_PATH);
  return { ...rendered, user: userEvent.setup() };
}

const row = (name: string) => screen.findByRole('listitem', { name });
const button = async (name: string, label: string) =>
  within(await row(name)).getByRole('button', { name: label });

async function expectPressed(name: string, label: string) {
  const target = await button(name, label);
  await waitFor(() => expect(target).toHaveAttribute('aria-pressed', 'true'));
}

/** The app comes back to the foreground. */
function focusApp() {
  act(() => void window.dispatchEvent(new Event('visibilitychange')));
}

async function expectEveryActionDisabled() {
  for (const label of ['Presente', 'Falta', 'Justificado']) {
    await waitFor(async () => expect(await button('Ana Lima', label)).toBeDisabled());
  }
  expect(screen.getByRole('button', { name: 'Marcar todos presentes' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Incluir atleta' })).toBeDisabled();
  expect(await button('Ana Lima', 'Remover da chamada')).toBeDisabled();
}

async function expectAsToday() {
  expect(await button('Ana Lima', 'Presente')).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Marcar todos presentes' })).toBeEnabled();
  expect(screen.getByText('Pode ser alterada até 05/01/2027.')).toBeVisible();
  expect(screen.queryByText(CLOSED)).not.toBeInTheDocument();
}

describe('the "Afastado" note', () => {
  it('shows only while the shown mark is excused, queued taps included', async () => {
    mockRollCall();
    const { user } = openScreen();
    const bruno = await row('Bruno Souza');
    expect(within(bruno).getByText('Afastado')).toBeVisible();
    goOffline();

    await user.click(await button('Bruno Souza', 'Presente'));
    await expectPressed('Bruno Souza', 'Presente');
    expect(within(bruno).getByText('pendente')).toBeVisible();
    expect(within(bruno).queryByText('Afastado')).not.toBeInTheDocument();

    await user.click(await button('Bruno Souza', 'Justificado'));
    await expectPressed('Bruno Souza', 'Justificado');
    expect(within(bruno).getByText('Afastado')).toBeVisible();

    // Cleared: no mark, so no note.
    await user.click(await button('Bruno Souza', 'Justificado'));
    await waitFor(() => expect(within(bruno).queryByText('Afastado')).not.toBeInTheDocument());
  });
});

describe('the month of the roll call', () => {
  it('says "Mês fechado" and disables marking, adding and removing', async () => {
    mockRollCall();
    mockMonth(() => monthView({ status: 'closed' }));
    openScreen();

    expect(await screen.findByText(CLOSED)).toBeVisible();
    await expectEveryActionDisabled();
    expect(screen.queryByText(/Pode ser alterada até/)).not.toBeInTheDocument();
  });

  it('shows the end of the reopening instead of day 5', async () => {
    mockRollCall();
    mockMonth(() => reopenedMonth('2026-12-09T13:00:00.000Z'));
    openScreen();

    expect(await screen.findByText('Pode ser alterada até 09/12/2026 10:00.')).toBeVisible();
    expect(screen.queryByText(CLOSED)).not.toBeInTheDocument();
    expect(await button('Ana Lima', 'Presente')).toBeEnabled();
  });

  it('treats a reopening that has expired as closed', async () => {
    mockRollCall();
    mockMonth(() => reopenedMonth('2026-12-02T14:00:00.000Z'));
    openScreen();

    expect(await screen.findByText(CLOSED)).toBeVisible();
    await expectEveryActionDisabled();
  });

  it('closes when the reopening ends while the screen is open', async () => {
    mockRollCall();
    const closesAt = new Date(SERVER_NOW.getTime() + 1_500);
    const reads = mockMonth(() => reopenedMonth(closesAt.toISOString()));
    openScreen();
    expect(await screen.findByText(/Pode ser alterada até 02\/12\/2026 /)).toBeVisible();

    vi.setSystemTime(new Date(closesAt.getTime() + 1));

    expect(await screen.findByText(CLOSED, {}, { timeout: 3_000 })).toBeVisible();
    await waitFor(() => expect(reads.count).toBeGreaterThan(1));
  });

  it.each([
    ['answers 500', () => apiError(500, 'internal_error', 'Erro.')],
    ['cannot be reached', () => HttpResponse.error()],
  ])('behaves as today when the month %s', async (_case, answer) => {
    const { batches } = mockRollCall();
    const reads = mockMonth(answer);
    const { user } = openScreen();
    await row('Ana Lima');
    await waitFor(() => expect(reads.count).toBe(1));

    await expectAsToday();
    await user.click(await button('Ana Lima', 'Presente'));
    await waitFor(() => expect(batches).toHaveLength(1));
  });

  it('never delays a mark while the month has not answered', async () => {
    const { batches } = mockRollCall();
    server.use(http.get('*/api/attendance/months/:month', NEVER_ANSWERS));
    const { user } = openScreen();
    await row('Ana Lima');

    await expectAsToday();
    await user.click(await button('Ana Lima', 'Presente'));

    await expectPressed('Ana Lima', 'Presente');
    await waitFor(() => expect(batches).toHaveLength(1));
  });

  it('goes to /entrar when the month answers 401', async () => {
    mockRollCall();
    mockMonth(() => apiError(401, 'unauthorized', 'Sessão encerrada.'));
    // Installed as `main.tsx` does: any 401 of the API ends on the sign-in screen.
    const navigate = vi.fn(() => Promise.resolve());
    const uninstall = installUnauthorizedHandler({
      router: { navigate, state: { location: { pathname: ROLL_CALL_PATH, search: '', hash: '' } } },
    } as unknown as Parameters<typeof installUnauthorizedHandler>[0]);
    openScreen();

    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(expect.stringContaining('/entrar'), expect.anything()),
    );
    uninstall();
  });

  it('reads the month again when the app returns to the foreground', async () => {
    mockRollCall();
    let status: 'open' | 'closed' = 'open';
    const reads = mockMonth(() => monthView({ status }));
    openScreen();
    expect(await button('Ana Lima', 'Presente')).toBeEnabled();
    await waitFor(() => expect(reads.count).toBe(1));

    status = 'closed';
    focusApp();

    expect(await screen.findByText(CLOSED)).toBeVisible();
    await expectEveryActionDisabled();
  });

  it('reads the month again after a mark is refused because it closed', async () => {
    mockRollCall({ marks: () => apiError(409, 'attendance_month_closed', CLOSED_MESSAGE) });
    let status: 'open' | 'closed' = 'open';
    const reads = mockMonth(() => monthView({ status }));
    const { user } = openScreen();
    await row('Ana Lima');
    await waitFor(() => expect(reads.count).toBe(1));
    status = 'closed';

    await user.click(await button('Ana Lima', 'Presente'));

    const failed = await screen.findByRole('region', { name: 'Não enviadas' });
    expect(within(failed).getByText(CLOSED_MESSAGE)).toBeVisible();
    expect(await screen.findByText(CLOSED)).toBeVisible();
    await expectEveryActionDisabled();
  });

  it('still sends the marks queued before it learned the month is closed', async () => {
    const { batches } = mockRollCall({
      marks: () => apiError(409, 'attendance_month_closed', CLOSED_MESSAGE),
    });
    mockMonth(() => HttpResponse.error());
    const { user } = openScreen();
    await row('Ana Lima');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    server.use(http.get('*/api/auth/me', () => HttpResponse.error()));
    await user.click(await button('Ana Lima', 'Presente'));
    await expectPressed('Ana Lima', 'Presente');
    server.resetHandlers();
    mockRollCall({ marks: () => apiError(409, 'attendance_month_closed', CLOSED_MESSAGE) });
    mockMonth(() => monthView({ status: 'closed' }));

    comeBackOnline();

    const failed = await screen.findByRole('region', { name: 'Não enviadas' });
    expect(within(failed).getByRole('listitem')).toHaveTextContent('Ana Lima: Presente');
    expect(await screen.findByText(CLOSED)).toBeVisible();
    expect(batches).toHaveLength(0);
  });

  it('stays locked when a later read of a closed month fails', async () => {
    mockRollCall();
    let answer: () => AttendanceMonth | Response = () => monthView({ status: 'closed' });
    const reads = mockMonth(() => answer());
    const { queryClient } = openScreen();
    expect(await screen.findByText(CLOSED)).toBeVisible();
    await waitFor(() => expect(reads.count).toBe(1));

    answer = () => HttpResponse.error();
    focusApp();
    await waitFor(() => expect(reads.count).toBe(2));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));

    expect(screen.getByText(CLOSED)).toBeVisible();
    await expectEveryActionDisabled();
  });

  it('counts the end of a reopening on the server clock when the phone runs behind', async () => {
    // The opening answer says the server is 10 minutes ahead of this phone.
    vi.setSystemTime(new Date(SERVER_NOW.getTime() - TEN_MINUTES));
    mockRollCall();
    mockMonth(() => reopenedMonth(new Date(SERVER_NOW.getTime() - 60_000).toISOString()));
    openScreen();

    expect(await screen.findByText(CLOSED)).toBeVisible();
    await expectEveryActionDisabled();
  });

  it('wakes up at the end of a reopening on the server clock when the phone runs behind', async () => {
    vi.setSystemTime(new Date(SERVER_NOW.getTime() - TEN_MINUTES));
    mockRollCall();
    const closesAt = new Date(SERVER_NOW.getTime() + 1_500);
    const reads = mockMonth(() => reopenedMonth(closesAt.toISOString()));
    openScreen();
    expect(await screen.findByText(/Pode ser alterada até 02\/12\/2026 /)).toBeVisible();

    // The server's clock reaches the end of the reopening; the phone's is still 10 minutes behind.
    vi.setSystemTime(new Date(closesAt.getTime() - TEN_MINUTES));

    expect(await screen.findByText(CLOSED, {}, { timeout: 3_000 })).toBeVisible();
    await waitFor(() => expect(reads.count).toBeGreaterThan(1));
  });

  it('blocks a removal dialog that is already open', async () => {
    mockRollCall();
    let status: 'open' | 'closed' = 'open';
    mockMonth(() => monthView({ status }));
    const { user } = openScreen();
    await user.click(await button('Ana Lima', 'Remover da chamada'));
    const dialog = await screen.findByRole('dialog');

    status = 'closed';
    focusApp();

    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Remover' })).toBeDisabled(),
    );
    expect(within(dialog).getByRole('alert')).toHaveTextContent(CLOSED);
  });

  it('blocks an add dialog that is already open', async () => {
    mockRollCall();
    server.use(
      http.get('*/api/athletes/picker', () => HttpResponse.json({ athletes: [], total: 0 })),
    );
    let status: 'open' | 'closed' = 'open';
    mockMonth(() => monthView({ status }));
    const { user } = openScreen();
    await row('Ana Lima');
    await user.click(screen.getByRole('button', { name: 'Incluir atleta' }));
    const dialog = await screen.findByRole('dialog');

    status = 'closed';
    focusApp();

    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Incluir' })).toBeDisabled(),
    );
  });

  it('reads the month again when a removal is refused because it closed', async () => {
    mockRollCall();
    let status: 'open' | 'closed' = 'open';
    mockMonth(() => monthView({ status }));
    server.use(
      http.post('*/api/attendance/sessions/:id/athletes/:athleteId/remove', () => {
        status = 'closed';
        return apiError(409, 'attendance_month_closed', CLOSED_MESSAGE);
      }),
    );
    const { user } = openScreen();
    await user.click(await button('Ana Lima', 'Remover da chamada'));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Motivo'), 'Saiu do grupo');

    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));

    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Remover' })).toBeDisabled(),
    );
  });

  it('reads the month again when an add is refused because it closed', async () => {
    mockRollCall();
    let status: 'open' | 'closed' = 'open';
    const reads = mockMonth(() => monthView({ status }));
    server.use(
      http.get('*/api/athletes/picker', () =>
        HttpResponse.json({
          athletes: [
            { id: 'athlete-eva', fullName: 'Eva Melo', category: null, technicalLevel: null },
          ],
          total: 1,
        }),
      ),
      http.post('*/api/attendance/sessions/:id/athletes', () => {
        status = 'closed';
        return apiError(409, 'attendance_month_closed', CLOSED_MESSAGE);
      }),
    );
    const { user } = openScreen();
    await row('Ana Lima');
    await waitFor(() => expect(reads.count).toBe(1));
    await user.click(screen.getByRole('button', { name: 'Incluir atleta' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('searchbox'), 'Eva');
    await user.click(await within(dialog).findByRole('radio', { name: /Eva Melo/ }));

    await user.click(within(dialog).getByRole('button', { name: 'Incluir' }));

    await waitFor(() => expect(reads.count).toBe(2));
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Incluir' })).toBeDisabled(),
    );
  });
});
