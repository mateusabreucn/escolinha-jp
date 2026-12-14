import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser, mockSession } from '@/test/api-mocks';
import { renderRoutes } from '@/test/render-routes';
import { guardianUser, managementUser, mockSiteApi, trackSiteRequests } from './test-helpers';

describe('/site', () => {
  it.each([
    ['a coach', coachUser],
    ['a guardian', guardianUser],
  ])('shows the forbidden view to %s and sends no site request', async (_, user) => {
    mockSession(user);
    const requested = trackSiteRequests();
    renderRoutes('/site');
    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
    expect(screen.queryByRole('tab', { name: 'Corridas' })).not.toBeInTheDocument();
    expect(requested).toEqual([]);
  });

  it.each([
    ['management', managementUser],
    ['admin', adminUser],
  ])('opens on "Corridas" for %s with the four tabs', async (_, user) => {
    mockSession(user);
    mockSiteApi();
    renderRoutes('/site');
    expect(await screen.findByRole('heading', { name: 'Site', level: 1 })).toBeVisible();
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs).toEqual(['Corridas', 'Parceiros', 'Textos e fotos', 'Seções']);
    expect(screen.getByRole('tab', { name: 'Corridas' })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps the tab in the URL', async () => {
    mockSession(managementUser);
    mockSiteApi();
    const user = userEvent.setup();
    const { router } = renderRoutes('/site');
    await user.click(await screen.findByRole('tab', { name: 'Parceiros' }));
    expect(router.state.location.search).toBe('?aba=parceiros');
    expect(screen.getByRole('tab', { name: 'Parceiros' })).toHaveAttribute('aria-selected', 'true');
  });

  it.each([
    ['textos', 'Textos e fotos'],
    ['secoes', 'Seções'],
  ])('shows an "em breve" state on the "%s" tab', async (aba, label) => {
    mockSession(managementUser);
    mockSiteApi();
    renderRoutes(`/site?aba=${aba}`);
    const panel = await screen.findByRole('tabpanel', { name: label });
    expect(within(panel).getByText('Em breve')).toBeVisible();
  });

  it('says that the site updates in a few seconds', async () => {
    mockSession(managementUser);
    mockSiteApi();
    renderRoutes('/site');
    expect(
      await screen.findByText('Depois de salvar, o site é atualizado em alguns segundos.'),
    ).toBeVisible();
  });
});
