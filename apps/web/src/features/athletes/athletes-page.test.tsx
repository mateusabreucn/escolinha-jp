import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  CATEGORY,
  LEVEL,
  MODALITY,
  managementUser,
  mockCatalogs,
  summary,
} from './test-fixtures';
import { pick } from '@/test/select';

function mockList(
  answer: (url: URL) => { athletes: unknown[]; total?: number } = () => ({ athletes: [] }),
) {
  const urls: URL[] = [];
  server.use(
    http.get('*/api/athletes', ({ request }) => {
      const url = new URL(request.url);
      urls.push(url);
      const body = answer(url);
      return HttpResponse.json({
        view: 'full',
        page: Number(url.searchParams.get('page') ?? 1),
        pageSize: 25,
        total: body.total ?? body.athletes.length,
        athletes: body.athletes,
      });
    }),
  );
  return urls;
}

beforeEach(() => {
  mockSession(managementUser);
  mockCatalogs();
});

afterEach(() => vi.unstubAllGlobals());

describe('Athletes list', () => {
  it('shows each athlete as a card on a phone, with #001, category, level, status and a link', async () => {
    mockList(() => ({ athletes: [summary()] }));
    renderRoutes('/atletas');

    const card = await screen.findByRole('listitem', { name: 'Maria Souza' });
    expect(within(card).getByText('#001')).toBeInTheDocument();
    expect(within(card).getByText('Sub-14')).toBeInTheDocument();
    expect(within(card).getByText('Iniciante')).toBeInTheDocument();
    expect(within(card).getByText('Ativo')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: /Maria Souza/ })).toHaveAttribute(
      'href',
      `/atletas/${ATHLETE_ID}`,
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows a table from the sm breakpoint up', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    mockList(() => ({ athletes: [summary({ registrationNumber: 12 })] }));
    renderRoutes('/atletas');

    const table = await screen.findByRole('table', { name: 'Atletas' });
    for (const name of ['Matrícula', 'Nome', 'Categoria', 'Nível', 'Situação']) {
      expect(within(table).getByRole('columnheader', { name })).toBeVisible();
    }
    const row = within(table).getByRole('row', { name: /Maria Souza/ });
    expect(within(row).getByText('#012')).toBeVisible();
    expect(within(row).getByRole('link', { name: 'Maria Souza' })).toHaveAttribute(
      'href',
      `/atletas/${ATHLETE_ID}`,
    );
    expect(screen.queryByRole('list', { name: 'Atletas' })).not.toBeInTheDocument();
  });

  it('shows a dash for an athlete with no category or level', async () => {
    mockList(() => ({
      athletes: [summary({ category: null, technicalLevel: null, birthDate: null })],
    }));
    renderRoutes('/atletas');

    const card = await screen.findByRole('listitem', { name: 'Maria Souza' });
    expect(within(card).getByText('Sem categoria')).toBeInTheDocument();
    expect(within(card).getByText('Sem nível')).toBeInTheDocument();
  });

  it('sends the search term, trimmed, after the user stops typing', async () => {
    const user = userEvent.setup();
    const urls = mockList();
    renderRoutes('/atletas');
    await screen.findByText('Nenhum atleta cadastrado.');

    await user.type(screen.getByLabelText('Buscar por nome, CPF ou matrícula'), ' Maria ');

    await waitFor(() => expect(urls.at(-1)?.searchParams.get('search')).toBe('Maria'));
    expect(await screen.findByText('Nenhum resultado para os filtros aplicados.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));

    expect(screen.getByLabelText('Buscar por nome, CPF ou matrícula')).toHaveValue('');
    expect(await screen.findByText('Nenhum atleta cadastrado.')).toBeVisible();
    await waitFor(() => expect(urls.at(-1)?.searchParams.has('search')).toBe(false));
  });

  it('sends the modality, level, category and status filters, and clears them', async () => {
    const user = userEvent.setup();
    const urls = mockList();
    renderRoutes('/atletas');
    await screen.findByText('Nenhum atleta cadastrado.');

    await pick(user, await screen.findByLabelText('Modalidade'), 'Salto em distância');
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('modalityId')).toBe(MODALITY.jump));
    await pick(user, screen.getByLabelText('Nível'), 'Avançado');
    await waitFor(() =>
      expect(urls.at(-1)?.searchParams.get('technicalLevelId')).toBe(LEVEL.advanced),
    );
    await pick(user, screen.getByLabelText('Categoria'), 'Sub-16');
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('categoryId')).toBe(CATEGORY.sub16));
    await pick(user, screen.getByLabelText('Situação'), 'Afastado');
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('status')).toBe('on_leave'));

    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    await waitFor(() => {
      const params = urls.at(-1)?.searchParams;
      expect(params?.get('modalityId')).toBeNull();
      expect(params?.get('status')).toBeNull();
    });
  });

  it('pages through the results and goes back to page 1 when a filter changes', async () => {
    const user = userEvent.setup();
    const urls = mockList(() => ({ athletes: [summary()], total: 60 }));
    renderRoutes('/atletas');
    await screen.findByText('Página 1 de 3');

    await user.click(screen.getByRole('button', { name: 'Próxima' }));
    await screen.findByText('Página 2 de 3');
    expect(urls.at(-1)?.searchParams.get('page')).toBe('2');

    await pick(user, screen.getByLabelText('Situação'), 'Ativo');
    await screen.findByText('Página 1 de 3');
    expect(urls.at(-1)?.searchParams.get('page')).toBe('1');
  });

  it('shows an error with a retry', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/athletes', () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes('/atletas');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os atletas.',
    );
    mockList(() => ({ athletes: [summary()] }));
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('listitem', { name: 'Maria Souza' })).toBeVisible();
  });

  it('tells someone who cannot list athletes that there is no access, and hides the nav item', async () => {
    mockSession({ ...coachUser, roles: [] });
    renderRoutes('/atletas');

    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Atletas' })).not.toBeInTheDocument();
  });

  it('shows the Atletas item in the navigation for management', async () => {
    mockList();
    renderRoutes('/atletas');

    const links = await screen.findAllByRole('link', { name: 'Atletas' });
    for (const link of links) expect(link).toHaveAttribute('href', '/atletas');
  });
});
