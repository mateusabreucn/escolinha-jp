import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockSession } from '@/test/api-mocks';
import { renderRoutes } from '@/test/render-routes';
import { folder, mockFolder } from '@/features/documents/test-fixtures';
import {
  ATHLETE_ID,
  guardianUser,
  managementUser,
  mockCatalogs,
  mockGuardians,
  mockProfile,
} from './test-fixtures';

const PATH = `/atletas/${ATHLETE_ID}`;

beforeEach(() => {
  mockSession(managementUser);
  mockCatalogs();
  mockProfile();
  mockGuardians();
  mockFolder(() => folder([]));
});

afterEach(() => {
  vi.restoreAllMocks();
});

const selected = (name: string) => screen.findByRole('tab', { name, selected: true });

describe('Profile tab in the URL', () => {
  it('opens the tab named by ?aba', async () => {
    renderRoutes(`${PATH}?aba=documentos`);
    expect(await selected('Documentos')).toBeVisible();
  });

  it('writes ?aba when a tab is chosen', async () => {
    const user = userEvent.setup();
    const { router } = renderRoutes(PATH);
    await user.click(await screen.findByRole('tab', { name: 'Responsáveis' }));
    expect(router.state.location.search).toBe('?aba=responsaveis');
    expect(await selected('Responsáveis')).toBeVisible();
  });

  it('falls back to the first visible tab for an unknown ?aba', async () => {
    renderRoutes(`${PATH}?aba=nada`);
    expect(await selected('Dados')).toBeVisible();
  });

  it('falls back to the first visible tab when the tab is not allowed for the user', async () => {
    mockSession(guardianUser);
    renderRoutes(`/minha-area/${ATHLETE_ID}?aba=historico`);
    expect(await selected('Dados')).toBeVisible();
    expect(screen.queryByRole('tab', { name: 'Histórico' })).not.toBeInTheDocument();
  });

  it('scrolls the active tab into view', async () => {
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView');
    renderRoutes(`${PATH}?aba=documentos`);
    await selected('Documentos');
    expect(scrollIntoView).toHaveBeenCalled();
  });
});
