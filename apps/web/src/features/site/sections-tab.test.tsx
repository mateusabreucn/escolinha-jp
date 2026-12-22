import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import { managementUser, mockSiteApi } from './test-helpers';

describe('/site, aba Seções', () => {
  it('lists the five section switches with descriptions and the two always-visible sections', async () => {
    mockSession(managementUser);
    mockSiteApi({
      settings: {
        showRaces: true,
        showAbout: false,
        showPartners: true,
        showNews: true,
        showEvents: false,
      },
    });
    renderRoutes('/site?aba=secoes');

    expect(await screen.findByRole('switch', { name: 'Corridas' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Quem somos' })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'Parceiros' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Novidades' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Próximos eventos' })).not.toBeChecked();

    expect(screen.getByText('Topo')).toBeVisible();
    expect(screen.getByText('Onde estamos')).toBeVisible();
    expect(screen.getAllByText('Sempre visível')).toHaveLength(2);
  });

  it('shows a loading note and an error state with "Tentar novamente"', async () => {
    mockSession(managementUser);
    mockSiteApi();
    server.use(
      http.get(
        '*/api/site/settings',
        () => HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
        { once: true },
      ),
    );
    const user = userEvent.setup();
    renderRoutes('/site?aba=secoes');

    expect(await screen.findByText('Não foi possível carregar as seções.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('switch', { name: 'Corridas' })).toBeVisible();
  });

  it('toggles switches, saves and shows "Salvo."', async () => {
    mockSession(managementUser);
    const api = mockSiteApi({
      settings: {
        showRaces: true,
        showAbout: true,
        showPartners: true,
        showNews: true,
        showEvents: true,
      },
    });
    const user = userEvent.setup();
    renderRoutes('/site?aba=secoes');

    const newsSwitch = await screen.findByRole('switch', { name: 'Novidades' });
    const eventsSwitch = screen.getByRole('switch', { name: 'Próximos eventos' });
    await user.click(newsSwitch);
    await user.click(eventsSwitch);
    expect(newsSwitch).not.toBeChecked();
    expect(eventsSwitch).not.toBeChecked();

    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await inToasts().findByText('Salvo.')).toBeVisible();
    expect(api.bodies['PATCH /site/settings']?.[0]).toEqual({
      showRaces: true,
      showAbout: true,
      showPartners: true,
      showNews: false,
      showEvents: false,
    });
  });

  it('keeps toggled switches when save fails and shows a pt-BR error', async () => {
    mockSession(managementUser);
    mockSiteApi({ settings: { showPartners: true } });
    server.use(
      http.patch(
        '*/api/site/settings',
        () => HttpResponse.json(errorBody('internal', 'boom'), { status: 500 }),
        { once: true },
      ),
    );
    const user = userEvent.setup();
    renderRoutes('/site?aba=secoes');

    const partnersSwitch = await screen.findByRole('switch', { name: 'Parceiros' });
    await user.click(partnersSwitch);
    expect(partnersSwitch).not.toBeChecked();

    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(
      await inToasts().findByText('Não foi possível salvar as seções. Tente novamente.'),
    ).toBeVisible();
    expect(partnersSwitch).not.toBeChecked();
  });

  it('warns before leaving with unsaved changes', async () => {
    mockSession(managementUser);
    mockSiteApi({ settings: { showRaces: true } });
    const user = userEvent.setup();
    renderRoutes('/site?aba=secoes');

    const racesSwitch = await screen.findByRole('switch', { name: 'Corridas' });
    await user.click(racesSwitch);

    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);

    await user.click(screen.getByRole('tab', { name: 'Corridas' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Sair sem salvar?' });
    expect(dialog).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Continuar editando' }));
    expect(racesSwitch).not.toBeChecked();
  });
});
