import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { createMemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockWeek, weekAssignment, weekPayload } from '@/features/trainings/assignment-fixtures';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ASSIGNMENT_ID,
  ROLL_CALL_PATH,
  SESSION_ID,
  comeBackOnline,
  mockRollCall,
  record,
  session,
  useDeviceClock,
} from './test-fixtures';

useDeviceClock();
beforeEach(() => onlineManager.setOnline(true));

type Router = ReturnType<typeof createMemoryRouter>;
const SECTION_PATH = `/atribuicoes/${ASSIGNMENT_ID}`;

/** Both screens that count the roll call, with how many athletes the API says are marked. */
function mockCounts() {
  const state = { marked: 0 };
  mockWeek(() =>
    weekPayload([
      weekAssignment({
        attendance: { sessionId: SESSION_ID, marked: state.marked, expected: 4 },
      }),
    ]),
  );
  server.use(
    http.get('*/api/assignments/:id/attendance', () =>
      HttpResponse.json(
        session(
          Array.from({ length: 4 }, (_, index) =>
            record({
              athleteId: `athlete-${index}`,
              fullName: `Atleta ${index}`,
              status: index < state.marked ? 'present' : null,
              effectiveStatus: index < state.marked ? 'present' : null,
            }),
          ),
        ),
      ),
    ),
  );
  return state;
}

/** As in the app: what was read stays fresh, so only an invalidation reads it again. */
function openAt(path: string) {
  const rendered = renderRoutes(path);
  rendered.queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 60_000 } });
  return { ...rendered, user: userEvent.setup() };
}

const go = (router: Router, path: string) => act(() => router.navigate(path));
const count = (marked: number) =>
  screen.findByRole('link', { name: `Chamada: ${marked} de 4 marcados` });
const row = (name: string) => screen.findByRole('listitem', { name });

type Rendered = ReturnType<typeof openAt> & { queryClient: QueryClient };
type Change = (rendered: Rendered) => Promise<void>;

const changes: [string, Change][] = [
  [
    'a sync',
    async ({ user }) => {
      await user.click(within(await row('Ana Lima')).getByRole('button', { name: 'Presente' }));
      await waitFor(() => expect(screen.getByTestId('save-state')).toHaveTextContent(/^Salvo$/));
    },
  ],
  [
    'a removal',
    async ({ user }) => {
      server.use(
        http.post(
          '*/api/attendance/sessions/:id/athletes/:athleteId/remove',
          () => new HttpResponse(null, { status: 204 }),
        ),
      );
      await user.click(
        within(await row('Ana Lima')).getByRole('button', { name: 'Remover da chamada' }),
      );
      const dialog = await screen.findByRole('dialog');
      await user.type(within(dialog).getByLabelText('Motivo'), 'Saiu do grupo');
      await user.click(within(dialog).getByRole('button', { name: 'Remover' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    },
  ],
  [
    'an add',
    async ({ user }) => {
      server.use(
        http.get('*/api/athletes/picker', () =>
          HttpResponse.json({
            athletes: [
              { id: 'athlete-eva', fullName: 'Eva Melo', category: null, technicalLevel: null },
            ],
            total: 1,
          }),
        ),
        http.post('*/api/attendance/sessions/:id/athletes', () =>
          HttpResponse.json(
            record({ athleteId: 'athlete-eva', fullName: 'Eva Melo', added: true }),
            { status: 201 },
          ),
        ),
      );
      await row('Ana Lima');
      await user.click(screen.getByRole('button', { name: 'Incluir atleta' }));
      const dialog = await screen.findByRole('dialog');
      await user.type(within(dialog).getByRole('searchbox'), 'Eva');
      await user.click(await within(dialog).findByRole('radio', { name: /Eva Melo/ }));
      await user.click(within(dialog).getByRole('button', { name: 'Incluir' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    },
  ],
];

describe.each(changes)('after %s', (_name, change) => {
  it.each([
    ['the week card', '/semana'],
    ["the assignment's roll call section", SECTION_PATH],
  ])('%s reads again', async (_screen, path) => {
    mockRollCall();
    const state = mockCounts();
    const rendered = openAt(path);
    expect(await count(0)).toBeVisible();

    await go(rendered.router, ROLL_CALL_PATH);
    state.marked = 1;
    await change(rendered);
    await go(rendered.router, path);

    expect(await count(1)).toBeVisible();
  });
});

describe('a sync that runs from another screen', () => {
  it('reads the week card again', async () => {
    mockRollCall();
    const state = mockCounts();
    const { user, router } = openAt(ROLL_CALL_PATH);
    await row('Ana Lima');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    server.use(http.get('*/api/auth/me', () => HttpResponse.error()));
    await user.click(within(await row('Ana Lima')).getByRole('button', { name: 'Presente' }));
    await waitFor(async () =>
      expect(within(await row('Ana Lima')).getByText('pendente')).toBeVisible(),
    );
    await go(router, '/semana');
    expect(await count(0)).toBeVisible();

    server.resetHandlers();
    mockRollCall();
    mockCounts().marked = state.marked + 1;
    comeBackOnline();

    expect(await count(1)).toBeVisible();
  });
});

describe('the count of the assignment section', () => {
  it('counts an accepted justification as marked, not a pending one', async () => {
    mockRollCall();
    server.use(
      http.get('*/api/assignments/:id/attendance', () =>
        HttpResponse.json(
          session([
            record({ status: 'present', effectiveStatus: 'present' }),
            record({
              athleteId: 'b',
              fullName: 'Bia',
              effectiveStatus: 'excused',
              justification: 'accepted',
            }),
            record({ athleteId: 'c', fullName: 'Caio', justification: 'pending' }),
          ]),
        ),
      ),
    );

    openAt(SECTION_PATH);

    expect(await screen.findByRole('link', { name: 'Chamada: 2 de 3 marcados' })).toBeVisible();
  });
});
