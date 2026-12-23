import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { optionTexts } from '@/test/select';
import {
  ATHLETE_ID,
  coachSummary,
  managementUser,
  mockCatalogs,
  trackRequests,
} from './test-fixtures';

function mockCoachList(athletes: unknown[] = [coachSummary()]) {
  const urls: URL[] = [];
  server.use(
    http.get('*/api/athletes', ({ request }) => {
      urls.push(new URL(request.url));
      return HttpResponse.json({
        view: 'coach',
        page: 1,
        pageSize: 25,
        total: athletes.length,
        athletes,
      });
    }),
  );
  return urls;
}

function stubWide() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

const EMPTY = 'Você ainda não tem atletas.';
const NO_ACCESS = 'Você não tem permissão para ver esta página.';

beforeEach(() => {
  mockSession(coachUser);
  mockCatalogs();
});

afterEach(() => vi.unstubAllGlobals());

describe('Athletes list for a coach', () => {
  it('shows a coach the "Atletas" screen and menu item, but not "Inscrições"', async () => {
    mockCoachList();
    renderRoutes('/atletas');

    expect(await screen.findByRole('row', { name: 'Maria Souza' })).toBeVisible();
    expect(screen.queryByText(NO_ACCESS)).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Atletas' })).toHaveLength(2);
    expect(screen.queryByRole('link', { name: 'Inscrições' })).not.toBeInTheDocument();
  });

  it('shows each athlete with photo, category, level, modalities, status and a profile link', async () => {
    mockCoachList();
    renderRoutes('/atletas');

    const card = await screen.findByRole('row', { name: 'Maria Souza' });
    expect(within(card).getByRole('img', { name: 'Foto de Maria Souza' })).toHaveAttribute(
      'src',
      expect.stringContaining(`/api/athletes/${ATHLETE_ID}/photo`),
    );
    expect(within(card).getByText('Sub-14')).toBeInTheDocument();
    expect(within(card).getByText('Iniciante')).toBeInTheDocument();
    expect(within(card).getByText('100 m, Salto em distância')).toBeInTheDocument();
    expect(within(card).getByText('Ativo')).toBeInTheDocument();
    const link = within(card).getByRole('link', { name: 'Maria Souza' });
    expect(link).toHaveAttribute('href', `/atletas/${ATHLETE_ID}`);
    expect(within(card).queryByText(/#\d/)).not.toBeInTheDocument();
  });

  it('shows the initials, and asks for no photo, for an athlete who has none', async () => {
    mockCoachList([
      coachSummary({ hasPhoto: false, category: null, technicalLevel: null, modalities: [] }),
    ]);
    renderRoutes('/atletas');

    const card = await screen.findByRole('row', { name: 'Maria Souza' });
    expect(within(card).queryByRole('img')).not.toBeInTheDocument();
    expect(within(card).getByText('MS')).toBeInTheDocument();
    expect(within(card).getByText('Sem categoria')).toBeInTheDocument();
    expect(within(card).getByText('Sem nível')).toBeInTheDocument();
    expect(within(card).getByText('Sem modalidade')).toBeInTheDocument();
  });

  it('falls back to the initials when the photo cannot be loaded', async () => {
    mockCoachList();
    renderRoutes('/atletas');

    const card = await screen.findByRole('row', { name: 'Maria Souza' });
    fireEvent.error(within(card).getByRole('img'));

    expect(within(card).queryByRole('img')).not.toBeInTheDocument();
    expect(within(card).getByText('MS')).toBeInTheDocument();
  });

  it('shows a table with modalities and no registration number on a wide screen', async () => {
    stubWide();
    mockCoachList();
    renderRoutes('/atletas');

    const table = await screen.findByRole('table', { name: 'Atletas' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Nome', 'Categoria', 'Nível', 'Modalidades', 'Situação']);
    const row = within(table).getByRole('row', { name: /Maria Souza/ });
    expect(within(row).getByRole('img', { name: 'Foto de Maria Souza' })).toBeInTheDocument();
    expect(within(row).getByText('100 m, Salto em distância')).toBeVisible();
    expect(within(row).getByRole('link', { name: 'Maria Souza' })).toHaveAttribute(
      'href',
      `/atletas/${ATHLETE_ID}`,
    );
  });

  it('searches by name only', async () => {
    const user = userEvent.setup();
    const urls = mockCoachList();
    renderRoutes('/atletas');

    await user.type(await screen.findByLabelText('Buscar por nome'), 'Maria');

    await waitFor(() => expect(urls.at(-1)?.searchParams.get('search')).toBe('Maria'));
    expect(screen.queryByLabelText('Buscar por nome, CPF ou matrícula')).not.toBeInTheDocument();
  });

  it('never shows the CPF and registration label, while loading or after an error', async () => {
    server.use(
      http.get('*/api/athletes', () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes('/atletas');

    expect(await screen.findByRole('searchbox')).toHaveAccessibleName('Buscar por nome');
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.getByRole('searchbox')).toHaveAccessibleName('Buscar por nome');
  });

  it('keeps the full search label for an admin who is also a coach', async () => {
    mockSession({ ...coachUser, roles: ['coach', 'admin'] });
    server.use(
      http.get('*/api/athletes', () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes('/atletas');

    expect(await screen.findByRole('searchbox')).toHaveAccessibleName(
      'Buscar por nome, CPF ou matrícula',
    );
  });

  it.each([
    ['a coach', coachUser, ['Todas', 'Ativo', 'Afastado']],
    ['management', managementUser, ['Todas', 'Ativo', 'Afastado', 'Inativo']],
  ])('offers %s the statuses that can return athletes', async (_, user, expected) => {
    mockSession(user);
    mockCoachList();
    renderRoutes('/atletas');

    await screen.findByRole('row', { name: 'Maria Souza' });
    const field = screen.getByLabelText('Situação');
    expect(await optionTexts(userEvent.setup(), field)).toEqual(expected);
  });

  it('loads the list photos lazily', async () => {
    mockCoachList();
    renderRoutes('/atletas');

    const card = await screen.findByRole('row', { name: 'Maria Souza' });
    expect(within(card).getByRole('img', { name: 'Foto de Maria Souza' })).toHaveAttribute(
      'loading',
      'lazy',
    );
  });

  it('shows the empty state to a coach with no coached athlete', async () => {
    mockCoachList([]);
    renderRoutes('/atletas');

    expect(await screen.findByText(EMPTY)).toBeVisible();
    expect(
      screen.getByText(
        'Aqui aparecem os atletas dos seus grupos e os que têm um treino individual seu marcado de hoje em diante.',
      ),
    ).toBeVisible();
    expect(screen.queryByText('Nenhum atleta cadastrado.')).not.toBeInTheDocument();
  });

  it('says that a search found nothing, instead of the empty state', async () => {
    const user = userEvent.setup();
    mockCoachList([]);
    renderRoutes('/atletas');
    await screen.findByText(EMPTY);

    await user.type(screen.getByLabelText('Buscar por nome'), 'Zeca');

    expect(await screen.findByText('Nenhum resultado para os filtros aplicados.')).toBeVisible();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
  });

  it('shows loading, then an error with a retry that loads the list', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/athletes', () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes('/atletas');
    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os atletas.',
    );
    mockCoachList();
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await screen.findByRole('row', { name: 'Maria Souza' })).toBeVisible();
  });

  it('follows the view the API answers, whatever the role of the session', async () => {
    mockSession(managementUser);
    mockCoachList();
    renderRoutes('/atletas');

    const card = await screen.findByRole('row', { name: 'Maria Souza' });
    expect(within(card).getByText('100 m, Salto em distância')).toBeInTheDocument();
  });

  it('keeps someone with no staff role out, without asking for the list', async () => {
    mockSession({ ...coachUser, roles: [] });
    const requests = trackRequests();
    renderRoutes('/atletas');

    expect(await screen.findByText(NO_ACCESS)).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Atletas' })).not.toBeInTheDocument();
    expect(requests.urls).not.toContain('/api/athletes');
    requests.stop();
  });
});
