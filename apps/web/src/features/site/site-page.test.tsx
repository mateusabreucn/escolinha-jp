import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { adminUser, coachUser, mockSession } from '@/test/api-mocks';
import { renderRoutes } from '@/test/render-routes';
import { loadRuntimeConfig, resetRuntimeConfig } from './site-url';
import { guardianUser, managementUser, mockSiteApi, trackSiteRequests } from './test-helpers';

describe('/site', () => {
  afterEach(() => {
    resetRuntimeConfig();
  });

  it.each([
    ['a coach', coachUser],
    ['a guardian', guardianUser],
  ])('shows the forbidden view to %s and sends no site request', async (_, user) => {
    mockSession(user);
    const requested = trackSiteRequests();
    renderRoutes('/site');
    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
    expect(screen.queryByRole('tab', { name: 'Corridas' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Ver o site/i })).not.toBeInTheDocument();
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

  it('renders the real "Textos e fotos" and "Seções" tabs instead of "Em breve"', async () => {
    mockSession(managementUser);
    mockSiteApi();
    const user = userEvent.setup();
    renderRoutes('/site?aba=textos');
    const contentPanel = await screen.findByRole('tabpanel', { name: 'Textos e fotos' });
    expect(await within(contentPanel).findByLabelText('Título principal')).toBeVisible();
    expect(within(contentPanel).queryByText('Em breve')).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Seções' }));
    const sectionsPanel = await screen.findByRole('tabpanel', { name: 'Seções' });
    expect(await within(sectionsPanel).findByRole('switch', { name: /Corridas/i })).toBeVisible();
    expect(within(sectionsPanel).queryByText('Em breve')).not.toBeInTheDocument();
  });

  it('shows a "Ver o site" link opening the configured public URL in a new tab', async () => {
    await loadRuntimeConfig(() =>
      Promise.resolve(new Response(JSON.stringify({ siteUrl: 'https://escolinhajp.com.br' }))),
    );
    mockSession(managementUser);
    mockSiteApi();
    renderRoutes('/site');
    const link = await screen.findByRole('link', { name: /Ver o site/i });
    expect(link).toBeVisible();
    expect(link).toHaveAttribute('href', 'https://escolinhajp.com.br');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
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
