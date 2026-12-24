import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockSession } from '@/test/api-mocks';
import { anyGreeting } from '@/test/greeting';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  MARIA_ID,
  PEDRO_ID,
  derivedUser,
  maria,
  mockAthletes,
  pedro,
  staffUser,
} from './test-fixtures';
import { STORAGE_KEY } from './use-acting-context';
import { optionTexts, pick } from '@/test/select';

beforeEach(() => {
  localStorage.clear();
  mockAthletes([maria, pedro]);
  server.use(
    http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
  );
});
afterEach(() => vi.restoreAllMocks());

const switcher = () => screen.findByRole('combobox', { name: 'Área' });

describe('Context switcher', () => {
  it('is hidden when the user has no athlete to act for', async () => {
    mockSession(staffUser());
    renderRoutes('/');
    await screen.findByRole('heading', { level: 1, name: anyGreeting });
    expect(screen.queryByRole('combobox', { name: 'Área' })).not.toBeInTheDocument();
  });

  it('lists "Minha área" for self and "Área de <first name>" for each guardian entry', async () => {
    mockSession(derivedUser([maria, pedro]));
    renderRoutes(`/minha-area/${MARIA_ID}`);
    const select = await switcher();
    expect(await optionTexts(userEvent, select)).toEqual(['Minha área', 'Área de Pedro']);
    expect(select).toHaveValue(MARIA_ID);
    expect(select).toHaveClass('min-h-11');
  });

  it('shows the switcher to staff who also act for an athlete, and keeps their home', async () => {
    mockSession(staffUser([pedro]));
    const { router } = renderRoutes('/');
    expect(await screen.findByRole('heading', { level: 1, name: anyGreeting })).toBeInTheDocument();
    expect(await switcher()).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
  });

  it('switching changes the URL and the profile', async () => {
    mockSession(derivedUser([maria, pedro]));
    const { router } = renderRoutes(`/minha-area/${MARIA_ID}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Maria Souza' })).toBeVisible();

    await pick(userEvent, await switcher(), PEDRO_ID);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Pedro Souza Lima' }),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe(`/minha-area/${PEDRO_ID}`);
  });

  it('shows the right child after switching A to B and back to A with the profiles cached', async () => {
    mockSession(derivedUser([maria, pedro]));
    renderRoutes(`/minha-area/${MARIA_ID}`);
    expect(await screen.findByLabelText('Nome completo')).toHaveValue('Maria Souza');

    await pick(userEvent, await switcher(), PEDRO_ID);
    await waitFor(() =>
      expect(screen.getByLabelText('Nome completo')).toHaveValue('Pedro Souza Lima'),
    );
    await pick(userEvent, await switcher(), MARIA_ID);

    expect(await screen.findByRole('heading', { level: 1, name: 'Maria Souza' })).toBeVisible();
    expect(screen.getByLabelText('Nome completo')).toHaveValue('Maria Souza');
    expect(screen.getByRole('img', { name: 'Foto de Maria Souza' })).toHaveAttribute(
      'src',
      expect.stringContaining(MARIA_ID),
    );
  });

  it('remembers only the athlete id in localStorage', async () => {
    mockSession(derivedUser([maria, pedro]));
    renderRoutes(`/minha-area/${MARIA_ID}`);
    await pick(userEvent, await switcher(), PEDRO_ID);
    expect(localStorage.length).toBe(1);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(PEDRO_ID);
  });
});

describe('Home for a user with only derived access', () => {
  it('sends a single guardian entry straight to that athlete', async () => {
    mockSession(derivedUser([pedro]));
    const { router } = renderRoutes('/');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Pedro Souza Lima' }),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe(`/minha-area/${PEDRO_ID}`);
  });

  it('goes to the remembered athlete when it is in actingFor', async () => {
    localStorage.setItem(STORAGE_KEY, PEDRO_ID);
    mockSession(derivedUser([maria, pedro]));
    const { router } = renderRoutes('/');
    await screen.findByRole('heading', { level: 1, name: 'Pedro Souza Lima' });
    expect(router.state.location.pathname).toBe(`/minha-area/${PEDRO_ID}`);
  });

  it('ignores a remembered id that is not in actingFor and uses the first entry', async () => {
    localStorage.setItem(STORAGE_KEY, 'ffffffff-ffff-4fff-8fff-ffffffffffff');
    mockSession(derivedUser([maria, pedro]));
    const { router } = renderRoutes('/');
    await screen.findByRole('heading', { level: 1, name: 'Maria Souza' });
    expect(router.state.location.pathname).toBe(`/minha-area/${MARIA_ID}`);
  });

  it('falls back to the first entry when localStorage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    mockSession(derivedUser([maria, pedro]));
    renderRoutes('/');
    await screen.findByRole('heading', { level: 1, name: 'Maria Souza' });
    await pick(userEvent, await switcher(), PEDRO_ID);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Pedro Souza Lima' }),
    ).toBeVisible();
  });
});

describe('/minha-area', () => {
  it('opens the athlete from the URL, so a link works on another device', async () => {
    mockSession(derivedUser([maria, pedro]));
    renderRoutes(`/minha-area/${PEDRO_ID}`);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Pedro Souza Lima' }),
    ).toBeVisible();
    expect(await switcher()).toHaveValue(PEDRO_ID);
  });

  it('redirects /minha-area to the resolved athlete', async () => {
    mockSession(derivedUser([maria, pedro]));
    const { router } = renderRoutes('/minha-area');
    await screen.findByRole('heading', { level: 1, name: 'Maria Souza' });
    expect(router.state.location.pathname).toBe(`/minha-area/${MARIA_ID}`);
  });

  it('shows an empty state when the user has nobody to act for', async () => {
    mockSession(staffUser());
    renderRoutes('/minha-area');
    expect(await screen.findByText('Você não tem uma área para acessar.')).toBeVisible();
  });

  it('leaves the decision to the API: an athlete outside actingFor still gets its answer', async () => {
    server.use(
      http.get('*/api/athletes/:id', () =>
        HttpResponse.json({ error: { code: 'forbidden', message: 'x' } }, { status: 403 }),
      ),
    );
    mockSession(derivedUser([maria]));
    renderRoutes(`/minha-area/${PEDRO_ID}`);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Você não tem permissão para ver esta página.',
    );
  });
});
