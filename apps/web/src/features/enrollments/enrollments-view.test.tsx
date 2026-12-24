import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { chooseSignOut } from '@/test/account-menu';
import { errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { managementUser, mockModalities, summary } from './test-fixtures';

const SEARCH = 'Buscar por nome, CPF ou protocolo';
const TERM = '529.982.247-25';

function mockQueue(total = 60) {
  const urls: URL[] = [];
  server.use(
    http.get('*/api/enrollments', ({ request }) => {
      const url = new URL(request.url);
      urls.push(url);
      return HttpResponse.json({
        page: Number(url.searchParams.get('page')),
        pageSize: 25,
        total,
        enrollments: [summary()],
      });
    }),
    // Read by "Copiar link de inscrição".
    http.get('*/api/settings/foundation', () =>
      HttpResponse.json(errorBody('not_found', 'x'), { status: 404 }),
    ),
    http.get('*/api/enrollments/:id', () =>
      HttpResponse.json(errorBody('not_found', 'Inscrição não encontrada.'), { status: 404 }),
    ),
  );
  return urls;
}

type Router = ReturnType<typeof renderRoutes>['router'];

function address(router: Router) {
  const { pathname, search, hash } = router.state.location;
  return decodeURIComponent(pathname + search + hash);
}

/** "Aprovadas", a search for a CPF, page 2. */
async function filterQueue(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('row', { name: 'Maria Souza' });
  await user.click(screen.getByRole('tab', { name: 'Aprovadas' }));
  await user.type(screen.getByLabelText(SEARCH), TERM);
  await user.click(await screen.findByRole('button', { name: 'Próxima' }));
  await screen.findByText('Página 2 de 3');
}

async function openRecord(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('link', { name: 'Maria Souza' }));
  await screen.findByRole('link', { name: 'Voltar para inscrições' });
}

async function expectSameView(urls: URL[]) {
  expect(await screen.findByText('Página 2 de 3')).toBeVisible();
  expect(screen.getByRole('tab', { name: 'Aprovadas' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByLabelText(SEARCH)).toHaveValue(TERM);
  const last = urls.at(-1)?.searchParams;
  expect(last?.get('search')).toBe(TERM);
  expect(last?.get('status')).toBe('approved');
  expect(last?.get('page')).toBe('2');
}

beforeEach(() => {
  mockSession(managementUser);
  mockModalities();
  localStorage.clear();
  sessionStorage.clear();
});

describe('Enrollment queue view', () => {
  it('keeps the tab and page in the address, and never the search text', async () => {
    const user = userEvent.setup();
    mockQueue();
    const { router } = renderRoutes('/inscricoes');

    await filterQueue(user);

    expect(address(router)).toBe('/inscricoes?situacao=approved&pagina=2');
    expect(router.state.location.state).toBeNull();
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain(TERM);
  });

  it('returns to the same view through "Voltar"', async () => {
    const user = userEvent.setup();
    const urls = mockQueue();
    const { router } = renderRoutes('/inscricoes');
    await filterQueue(user);
    await openRecord(user);

    await user.click(screen.getByRole('link', { name: 'Voltar para inscrições' }));

    await expectSameView(urls);
    expect(address(router)).toBe('/inscricoes?situacao=approved&pagina=2');
  });

  it('returns to the same view through the browser back button', async () => {
    const user = userEvent.setup();
    const urls = mockQueue();
    const { router } = renderRoutes('/inscricoes');
    await filterQueue(user);
    await openRecord(user);

    await router.navigate(-1);

    await expectSameView(urls);
  });

  it('forgets the search text on a new visit from the menu', async () => {
    const user = userEvent.setup();
    mockQueue();
    renderRoutes('/inscricoes');
    await filterQueue(user);
    await openRecord(user);

    await user.click(screen.getAllByRole('link', { name: 'Inscrições' })[0]!);

    expect(await screen.findByLabelText(SEARCH)).toHaveValue('');
    expect(screen.getByRole('tab', { name: 'Pendentes' })).toHaveAttribute('aria-selected', 'true');
  });

  it('opens the view the address asks for', async () => {
    const urls = mockQueue();
    renderRoutes('/inscricoes?situacao=rejected&pagina=3');

    expect(await screen.findByText('Página 3 de 3')).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Recusadas' })).toHaveAttribute('aria-selected', 'true');
    expect(urls[0]?.searchParams.get('page')).toBe('3');
  });

  it.each(['situacao=nada&pagina=-2', 'situacao=&pagina=2.5', 'pagina=abc', 'pagina=999999999'])(
    'falls back to the default for %s',
    async (query) => {
      const urls = mockQueue();
      renderRoutes(`/inscricoes?${query}`);

      expect(await screen.findByText('Página 1 de 3')).toBeVisible();
      expect(screen.getByRole('tab', { name: 'Pendentes' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      expect(urls[0]?.searchParams.get('status')).toBe('pending');
      expect(urls[0]?.searchParams.get('page')).toBe('1');
    },
  );

  it('goes to the first page when the address asks for a page past the end', async () => {
    mockQueue();
    const { router } = renderRoutes('/inscricoes?situacao=approved&pagina=9');

    expect(await screen.findByText('Página 1 de 3')).toBeVisible();
    await waitFor(() => expect(address(router)).toBe('/inscricoes?situacao=approved'));
  });

  it('drops the kept search text on sign-out', async () => {
    const user = userEvent.setup();
    mockQueue();
    server.use(http.post('*/api/auth/logout', () => new HttpResponse(null, { status: 204 })));
    const { router, queryClient } = renderRoutes('/inscricoes');
    await filterQueue(user);
    const kept = () =>
      JSON.stringify(
        queryClient
          .getQueryCache()
          .getAll()
          .map((query) => [query.queryKey, query.state.data]),
      );
    expect(kept()).toContain('list-view');

    await chooseSignOut(user);
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));

    await waitFor(() => expect(kept()).not.toContain(TERM));
  });

  it('does not give the search text to another user of the same device', async () => {
    const user = userEvent.setup();
    mockQueue();
    const { queryClient } = renderRoutes('/inscricoes');
    await filterQueue(user);
    await openRecord(user);

    // The session changed under the panel (another tab), with no public page in between.
    mockSession({ ...managementUser, id: 'someone-else' });
    await queryClient.refetchQueries();
    await user.click(
      within(screen.getByRole('main')).getByRole('link', { name: 'Voltar para inscrições' }),
    );

    expect(await screen.findByLabelText(SEARCH)).toHaveValue('');
  });
});
