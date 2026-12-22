import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  OTHER_TRAINING_ID,
  TRAINING_ID,
  errorBody,
  managementOnlyUser,
  mockLibrary,
  otherCoachUser,
  ownerUser,
  summary,
} from './test-fixtures';

beforeEach(() => mockSession(ownerUser));
afterEach(() => vi.unstubAllGlobals());

describe('Trainings library', () => {
  it('shows each training as a card on a phone, with owner, mode, "Em uso" and a link', async () => {
    mockLibrary(() => [
      summary({ inUse: true }),
      summary({
        id: OTHER_TRAINING_ID,
        title: 'Resistência',
        mode: 'pdf',
        hasPdf: true,
        goal: null,
        owner: { userId: otherCoachUser.id, name: otherCoachUser.fullName },
      }),
    ]);
    renderRoutes('/treinos');

    const card = await screen.findByRole('listitem', { name: 'Velocidade e saída' });
    expect(within(card).getByRole('link', { name: 'Velocidade e saída' })).toHaveAttribute(
      'href',
      `/treinos/${TRAINING_ID}`,
    );
    expect(within(card).getByText('Caio Treinador')).toBeInTheDocument();
    expect(within(card).getByText('Montado no sistema')).toBeInTheDocument();
    expect(within(card).getByText('Em uso')).toBeInTheDocument();

    const pdfCard = screen.getByRole('listitem', { name: 'Resistência' });
    expect(within(pdfCard).getByText('PDF')).toBeInTheDocument();
    expect(within(pdfCard).getByText('Rita Treinadora')).toBeInTheDocument();
    expect(within(pdfCard).queryByText('Em uso')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows a table from the sm breakpoint up', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    mockLibrary(() => [summary({ inUse: true })]);
    renderRoutes('/treinos');

    const table = await screen.findByRole('table', { name: 'Treinos' });
    for (const name of ['Título', 'Treinador(a)', 'Tipo', 'Situação']) {
      expect(within(table).getByRole('columnheader', { name })).toBeVisible();
    }
    const row = within(table).getByRole('row', { name: /Velocidade e saída/ });
    expect(within(row).getByText('Em uso')).toBeVisible();
    expect(within(row).getByRole('link', { name: 'Velocidade e saída' })).toHaveAttribute(
      'href',
      `/treinos/${TRAINING_ID}`,
    );
  });

  it('opens on "Meus" for a coach and asks the API for their own trainings', async () => {
    const urls = mockLibrary(() => [summary()]);
    renderRoutes('/treinos');

    await screen.findByRole('listitem', { name: 'Velocidade e saída' });
    expect(urls.at(-1)?.searchParams.get('mine')).toBe('true');
    expect(screen.getByRole('button', { name: 'Meus' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('switches to "Todos" and back, sending `mine` only for "Meus"', async () => {
    const user = userEvent.setup();
    const urls = mockLibrary(() => [summary()]);
    renderRoutes('/treinos');
    await screen.findByRole('listitem', { name: 'Velocidade e saída' });

    await user.click(screen.getByRole('button', { name: 'Todos' }));
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('mine')).not.toBe('true'));
    expect(screen.getByRole('button', { name: 'Todos' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Meus' }));
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('mine')).toBe('true'));
  });

  it('opens on "Todos" for management without the coach role, who own nothing', async () => {
    mockSession(managementOnlyUser);
    const urls = mockLibrary(() => [summary()]);
    renderRoutes('/treinos');

    await screen.findByRole('listitem', { name: 'Velocidade e saída' });
    expect(urls.at(-1)?.searchParams.get('mine')).not.toBe('true');
    expect(screen.getByRole('button', { name: 'Todos' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('sends the search term, trimmed, after the user stops typing', async () => {
    const user = userEvent.setup();
    const urls = mockLibrary();
    renderRoutes('/treinos');
    await screen.findByText('Você ainda não tem treinos.');

    await user.type(screen.getByLabelText('Buscar pelo título'), ' saída ');

    await waitFor(() => expect(urls.at(-1)?.searchParams.get('search')).toBe('saída'));
    expect(await screen.findByText('Nenhum resultado para os filtros aplicados.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));

    expect(screen.getByLabelText('Buscar pelo título')).toHaveValue('');
    expect(await screen.findByText('Você ainda não tem treinos.')).toBeVisible();
  });

  it('offers "Novo treino" to a coach and links to the new-training screen', async () => {
    mockLibrary();
    renderRoutes('/treinos');

    expect(await screen.findByRole('link', { name: 'Novo treino' })).toHaveAttribute(
      'href',
      '/treinos/novo',
    );
  });

  it('hides "Novo treino" from management without the coach role', async () => {
    mockSession(managementOnlyUser);
    mockLibrary(() => [summary()]);
    renderRoutes('/treinos');

    await screen.findByRole('listitem', { name: 'Velocidade e saída' });
    expect(screen.queryByRole('link', { name: 'Novo treino' })).not.toBeInTheDocument();
  });

  it('hides "Novo treino" from an admin without the coach role', async () => {
    mockSession(adminUser);
    mockLibrary();
    renderRoutes('/treinos');
    await screen.findByText('Nenhum treino cadastrado.');
    expect(screen.queryByRole('link', { name: 'Novo treino' })).not.toBeInTheDocument();
  });

  it('shows the empty state of "Meus" with a way to see every training', async () => {
    const user = userEvent.setup();
    mockLibrary((url) => (url.searchParams.get('mine') === 'true' ? [] : [summary()]));
    renderRoutes('/treinos');

    expect(await screen.findByText('Você ainda não tem treinos.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Ver todos os treinos' }));
    expect(await screen.findByRole('listitem', { name: 'Velocidade e saída' })).toBeVisible();
  });

  it('shows a loading line while the library is on its way', async () => {
    server.use(
      http.get('*/api/trainings', async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return HttpResponse.json([]);
      }),
    );
    renderRoutes('/treinos');

    expect(await screen.findByRole('status')).toHaveTextContent('Carregando…');
    expect(await screen.findByText('Você ainda não tem treinos.')).toBeVisible();
  });

  it('shows an error with a retry', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/trainings', () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes('/treinos');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os treinos.',
    );
    mockLibrary(() => [summary()]);
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('listitem', { name: 'Velocidade e saída' })).toBeVisible();
  });

  it('tells a guardian, who cannot list trainings, that there is no access', async () => {
    mockSession({
      ...ownerUser,
      id: 'user-guardian',
      roles: [],
      derived: { athleteIds: [], guardianOfAthleteIds: ['a'] },
    });
    renderRoutes('/treinos');

    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Treinos' })).not.toBeInTheDocument();
  });
});
