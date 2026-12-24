import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { pick } from '@/test/select';
import {
  CATEGORY,
  LEVEL,
  MODALITY,
  coachSummary,
  managementUser,
  mockCatalogs,
  summary,
} from './test-fixtures';

const TERM = 'Maria';
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

function mockList(view: 'full' | 'coach', total = 60) {
  const urls: URL[] = [];
  server.use(
    http.get('*/api/athletes', ({ request }) => {
      const url = new URL(request.url);
      urls.push(url);
      return HttpResponse.json({
        view,
        page: Number(url.searchParams.get('page')),
        pageSize: 25,
        total,
        athletes: [view === 'full' ? summary() : coachSummary()],
      });
    }),
    http.get('*/api/athletes/:id', () =>
      HttpResponse.json(errorBody('not_found', 'Atleta não encontrado.'), { status: 404 }),
    ),
  );
  return urls;
}

type Router = ReturnType<typeof renderRoutes>['router'];

function address(router: Router) {
  const { pathname, search, hash } = router.state.location;
  return decodeURIComponent(pathname + search + hash);
}

const ADDRESS =
  `/atletas?modalidade=${MODALITY.jump}&nivel=${LEVEL.advanced}` +
  `&categoria=${CATEGORY.sub16}&situacao=on_leave&pagina=2`;

beforeEach(() => {
  mockCatalogs();
  localStorage.clear();
  sessionStorage.clear();
});

describe.each([
  { view: 'full', actor: managementUser, searchLabel: 'Buscar por nome, CPF ou matrícula' },
  { view: 'coach', actor: coachUser, searchLabel: 'Buscar por nome' },
] as const)('Athletes list view ($view)', ({ view, actor, searchLabel }) => {
  beforeEach(() => mockSession(actor));

  async function filterList(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByRole('row', { name: 'Maria Souza' });
    await pick(user, await screen.findByLabelText('Modalidade'), 'Salto em distância');
    await pick(user, screen.getByLabelText('Nível'), 'Avançado');
    await pick(user, screen.getByLabelText('Categoria'), 'Sub-16');
    await pick(user, screen.getByLabelText('Situação'), 'Afastado');
    await user.type(screen.getByLabelText(searchLabel), TERM);
    await user.click(await screen.findByRole('button', { name: 'Próxima' }));
    await screen.findByText('Página 2 de 3');
  }

  async function openRecord(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('link', { name: 'Maria Souza' }));
    await screen.findByText(/não encontrado/i);
  }

  async function expectSameView(urls: URL[]) {
    expect(await screen.findByText('Página 2 de 3')).toBeVisible();
    expect(screen.getByLabelText(searchLabel)).toHaveValue(TERM);
    const last = urls.at(-1)?.searchParams;
    expect(last && Object.fromEntries(last)).toEqual({
      search: TERM,
      modalityId: MODALITY.jump,
      technicalLevelId: LEVEL.advanced,
      categoryId: CATEGORY.sub16,
      status: 'on_leave',
      page: '2',
      pageSize: '25',
    });
  }

  it('keeps the filters and page in the address, and never the search text', async () => {
    const user = userEvent.setup();
    mockList(view);
    const { router } = renderRoutes('/atletas');

    await filterList(user);

    expect(address(router)).toBe(ADDRESS);
    expect(router.state.location.state).toBeNull();
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain(TERM);
  });

  it('returns to the same view through "Atletas"', async () => {
    const user = userEvent.setup();
    const urls = mockList(view);
    const { router } = renderRoutes('/atletas');
    await filterList(user);
    await openRecord(user);

    const main = within(screen.getByRole('main'));
    await user.click(main.getByRole('link', { name: 'Voltar aos atletas' }));

    await expectSameView(urls);
    expect(address(router)).toBe(ADDRESS);
  });

  it('returns to the same view through the browser back button', async () => {
    const user = userEvent.setup();
    const urls = mockList(view);
    const { router } = renderRoutes('/atletas');
    await filterList(user);
    await openRecord(user);

    await router.navigate(-1);

    await expectSameView(urls);
  });

  it('falls back to the default for unknown and invalid values', async () => {
    const urls = mockList(view);
    renderRoutes(
      `/atletas?modalidade=x&nivel=1&categoria=${UNKNOWN_ID}&situacao=gone&pagina=0&search=abc`,
    );

    expect(await screen.findByText('Página 1 de 3')).toBeVisible();
    await waitFor(() => {
      const last = urls.at(-1)?.searchParams;
      expect(last && Object.fromEntries(last)).toEqual({ page: '1', pageSize: '25' });
    });
    expect(screen.getByLabelText(searchLabel)).toHaveValue('');
  });
});

describe('Athletes list view', () => {
  it('ignores the "inactive" status for a coach, who never gets inactive athletes', async () => {
    mockSession(coachUser);
    const urls = mockList('coach');
    renderRoutes('/atletas?situacao=inactive');

    await screen.findByRole('row', { name: 'Maria Souza' });
    expect(urls[0]?.searchParams.has('status')).toBe(false);
  });
});
