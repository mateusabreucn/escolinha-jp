import { getApiAuthMeQueryKey } from '@escolinha/api-client';
import { onlineManager } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANA,
  ROLL_CALL_PATH,
  SERVER_NOW,
  comeBackOnline,
  goOffline,
  mockRollCall,
  useDeviceClock,
} from '@/features/attendance/test-fixtures';
import { ownerUser } from '@/features/trainings/test-fixtures';
import { coachUser, mockNoSession, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';

useDeviceClock();
// TanStack Query keeps what the `offline` event told it for the whole file.
beforeEach(() => onlineManager.setOnline(true));

const SESSION_ERROR = /Não foi possível verificar sua sessão/;

/** The phone reports the signal lost, and every request fails from here on. */
function loseSignal() {
  goOffline();
  act(() => void window.dispatchEvent(new Event('offline')));
}

type Rendered = ReturnType<typeof renderRoutes>;

const sessionState = ({ queryClient }: Rendered) =>
  queryClient.getQueryState(getApiAuthMeQueryKey())!;

/** The check that has just started failed, and nothing is left waiting for the signal. */
async function expectFailedCheck(rendered: Rendered, failures: number) {
  await waitFor(() => expect(sessionState(rendered).errorUpdateCount).toBe(failures));
  expect(sessionState(rendered).fetchStatus).toBe('idle');
}

/** The app returns to the foreground after the session answer went stale. */
function returnToForeground() {
  vi.setSystemTime(new Date(SERVER_NOW.getTime() + 5 * 60_000));
  act(() => void window.dispatchEvent(new Event('visibilitychange')));
}

const refetchSession = ({ queryClient }: Rendered) =>
  act(() => queryClient.invalidateQueries({ queryKey: getApiAuthMeQueryKey() }));

async function startTypingATraining() {
  mockSession(ownerUser);
  const rendered = renderRoutes('/treinos/novo');
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Título'), 'Velocidade e saída');
  return rendered;
}

describe('a confirmed session when the signal drops', () => {
  it('keeps the screen and the half-filled form, on focus and on a refetch', async () => {
    const rendered = await startTypingATraining();

    loseSignal();
    returnToForeground();
    await expectFailedCheck(rendered, 1);
    await refetchSession(rendered);
    await expectFailedCheck(rendered, 2);

    expect(screen.getByRole('heading', { name: 'Novo treino' })).toBeVisible();
    expect(screen.getByLabelText('Título')).toHaveValue('Velocidade e saída');
    expect(screen.queryByText(SESSION_ERROR)).not.toBeInTheDocument();
    expect(rendered.router.state.location.pathname).toBe('/treinos/novo');
  });

  it('asks again when the signal returns, so a session ended meanwhile goes to /entrar', async () => {
    const rendered = await startTypingATraining();
    loseSignal();
    await refetchSession(rendered);
    await expectFailedCheck(rendered, 1);

    server.resetHandlers();
    mockNoSession();
    comeBackOnline();

    await waitFor(() => expect(rendered.router.state.location.pathname).toBe('/entrar'));
  });

  it('keeps the roll call as the confirmed user and sends the taps when the signal returns', async () => {
    const { batches } = mockRollCall();
    const rendered = renderRoutes(ROLL_CALL_PATH);
    const user = userEvent.setup();
    const ana = await screen.findByRole('listitem', { name: 'Ana Lima' });

    loseSignal();
    await refetchSession(rendered);
    await expectFailedCheck(rendered, 1);
    await user.click(within(ana).getByRole('button', { name: 'Presente' }));
    await waitFor(() => expect(within(ana).getByText('pendente')).toBeVisible());
    // Never remounted, and still the full session rather than the user kept on this phone.
    expect(ana).toBeInTheDocument();
    expect(rendered.queryClient.getQueryData(getApiAuthMeQueryKey())).toEqual(coachUser);

    server.resetHandlers();
    mockRollCall();
    let confirmations = 0;
    server.use(
      http.get('*/api/auth/me', () => {
        confirmations += 1;
        return HttpResponse.json(coachUser);
      }),
      http.put('*/api/attendance/sessions/:id/records', async ({ request }) => {
        const { records } = (await request.json()) as { records: (typeof batches)[number] };
        batches.push(records);
        return HttpResponse.json({ applied: records, stale: [], rejected: [] });
      }),
    );
    comeBackOnline();

    await waitFor(() => expect(confirmations).toBeGreaterThan(0));
    await waitFor(() => expect(batches.flat().map((mark) => mark.athleteId)).toContain(ANA));
  });
});
