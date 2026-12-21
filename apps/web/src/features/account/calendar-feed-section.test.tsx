import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import { guardianUser } from '@/features/athletes/test-fixtures';

const URL1 = 'http://localhost/api/calendar/feed.ics?token=primeiro-token-secreto';
const URL2 = 'http://localhost/api/calendar/feed.ics?token=segundo-token-secreto';

function mockSessionsList() {
  server.use(http.get('*/api/auth/sessions', () => HttpResponse.json({ sessions: [] })));
}

/** A stateful feed: GET reports whether a link exists, POST creates or replaces it, DELETE removes it. */
function mockFeed(initiallyActive = false) {
  let active = initiallyActive;
  let issued = 0;
  const calls: string[] = [];
  server.use(
    http.get('*/api/me/calendar-feed', () => {
      calls.push('GET');
      return HttpResponse.json({
        active,
        createdAt: active ? '2026-12-08T12:00:00.000Z' : null,
      });
    }),
    http.post('*/api/me/calendar-feed', () => {
      calls.push('POST');
      active = true;
      issued += 1;
      return HttpResponse.json({ url: issued === 1 ? URL1 : URL2 }, { status: 201 });
    }),
    http.delete('*/api/me/calendar-feed', () => {
      calls.push('DELETE');
      active = false;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return calls;
}

async function openSection() {
  return screen.findByRole('region', { name: 'Agenda no Google' });
}

beforeEach(() => {
  mockSessionsList();
});

describe('Minha conta → Agenda no Google (M7-D13)', () => {
  it('is available to every signed-in user, coaches and families included', async () => {
    for (const user of [coachUser, guardianUser, adminUser]) {
      mockSession(user);
      mockFeed();
      const { queryClient } = renderRoutes('/minha-conta');
      expect(await openSection()).toBeVisible();
      queryClient.clear();
      document.body.innerHTML = '';
    }
  });

  it('shows the help text: computer only, then the phone app, refreshed on Google schedule', async () => {
    mockSession(coachUser);
    mockFeed();
    renderRoutes('/minha-conta');
    const region = await openSection();
    expect(
      within(region).getByText(/só aceita adicionar uma agenda por link no computador/),
    ).toBeVisible();
    expect(
      within(region).getByText(/depois ela aparece também no aplicativo do celular/),
    ).toBeVisible();
    expect(within(region).getByText(/atualiza a agenda sozinho/)).toBeVisible();
    expect(within(region).getByText(/Só aparecem os eventos abertos/)).toBeVisible();
  });

  it('without a link, offers only "Criar link"', async () => {
    mockSession(coachUser);
    mockFeed();
    renderRoutes('/minha-conta');
    const region = await openSection();
    expect(await within(region).findByText('Você ainda não tem um link.')).toBeVisible();
    expect(within(region).getByRole('button', { name: 'Criar link' })).toBeVisible();
    expect(
      within(region).queryByRole('button', { name: 'Gerar novo link' }),
    ).not.toBeInTheDocument();
    expect(within(region).queryByRole('button', { name: 'Desativar' })).not.toBeInTheDocument();
  });

  it('shows the link once, right after it is created, with "Copiar link"', async () => {
    // `setup()` is what installs the clipboard stub in jsdom.
    const user = userEvent.setup();
    mockSession(coachUser);
    const calls = mockFeed();
    renderRoutes('/minha-conta');
    const region = await openSection();
    await user.click(await within(region).findByRole('button', { name: 'Criar link' }));
    const field = await within(region).findByLabelText('Seu link da agenda');
    expect(field).toHaveValue(URL1);
    expect(field).toHaveAttribute('readonly');
    expect(within(region).getByText(/aparece só agora/)).toBeVisible();
    await user.click(within(region).getByRole('button', { name: 'Copiar link' }));
    expect(await inToasts().findByText('Link copiado.')).toBeVisible();
    expect(await navigator.clipboard.readText()).toBe(URL1);
    expect(calls).toContain('POST');
  });

  it('never shows the link again after a reload: only that one exists, with "Gerar novo link"', async () => {
    mockSession(coachUser);
    mockFeed(true);
    renderRoutes('/minha-conta');
    const region = await openSection();
    expect(await within(region).findByText(/Link ativo desde 08\/12\/2026/)).toBeVisible();
    expect(within(region).queryByLabelText('Seu link da agenda')).not.toBeInTheDocument();
    expect(within(region).queryByRole('button', { name: 'Copiar link' })).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue(/token=/)).not.toBeInTheDocument();
    expect(within(region).getByRole('button', { name: 'Gerar novo link' })).toBeVisible();
    expect(within(region).getByRole('button', { name: 'Desativar' })).toBeVisible();
  });

  it('"Gerar novo link" warns that the old link stops, then shows the new one only', async () => {
    mockSession(coachUser);
    const calls = mockFeed(true);
    renderRoutes('/minha-conta');
    const region = await openSection();
    await userEvent.click(await within(region).findByRole('button', { name: 'Gerar novo link' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Gerar novo link' });
    expect(within(confirm).getByText(/O link atual deixa de funcionar na hora/)).toBeVisible();
    expect(calls).not.toContain('POST');
    await userEvent.click(within(confirm).getByRole('button', { name: 'Gerar novo link' }));
    expect(await within(region).findByLabelText('Seu link da agenda')).toHaveValue(URL1);
    expect(calls).toContain('POST');
  });

  it('keeps the old link when the new-link question is cancelled', async () => {
    mockSession(coachUser);
    const calls = mockFeed(true);
    renderRoutes('/minha-conta');
    const region = await openSection();
    await userEvent.click(await within(region).findByRole('button', { name: 'Gerar novo link' }));
    const confirm = await screen.findByRole('alertdialog');
    await userEvent.click(within(confirm).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(calls).not.toContain('POST');
  });

  it('"Desativar" asks first, then removes the link and goes back to "Criar link"', async () => {
    mockSession(coachUser);
    const calls = mockFeed(true);
    renderRoutes('/minha-conta');
    const region = await openSection();
    await userEvent.click(await within(region).findByRole('button', { name: 'Desativar' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Desativar link' });
    expect(calls).not.toContain('DELETE');
    await userEvent.click(within(confirm).getByRole('button', { name: 'Desativar' }));
    expect(await within(region).findByText('Você ainda não tem um link.')).toBeVisible();
    expect(await inToasts().findByText('Link desativado.')).toBeVisible();
    expect(calls).toContain('DELETE');
  });

  it('hides the link again once it is disabled right after being created', async () => {
    mockSession(coachUser);
    mockFeed();
    renderRoutes('/minha-conta');
    const region = await openSection();
    await userEvent.click(await within(region).findByRole('button', { name: 'Criar link' }));
    await within(region).findByLabelText('Seu link da agenda');
    await userEvent.click(within(region).getByRole('button', { name: 'Desativar' }));
    await userEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Desativar' }),
    );
    await waitFor(() =>
      expect(within(region).queryByLabelText('Seu link da agenda')).not.toBeInTheDocument(),
    );
  });

  it('shows an error with a retry when the state cannot be loaded', async () => {
    mockSession(coachUser);
    let calls = 0;
    server.use(
      http.get('*/api/me/calendar-feed', () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json(errorBody('internal', 'Erro.'), { status: 500 })
          : HttpResponse.json({ active: false, createdAt: null });
      }),
    );
    renderRoutes('/minha-conta');
    const region = await openSection();
    expect(
      await within(region).findByText('Não foi possível carregar a sua agenda.'),
    ).toBeVisible();
    await userEvent.click(within(region).getByRole('button', { name: 'Tentar novamente' }));
    expect(await within(region).findByRole('button', { name: 'Criar link' })).toBeVisible();
  });

  it('shows a generic error when creating the link fails, and no link', async () => {
    mockSession(coachUser);
    server.use(
      http.get('*/api/me/calendar-feed', () =>
        HttpResponse.json({ active: false, createdAt: null }),
      ),
      http.post('*/api/me/calendar-feed', () =>
        HttpResponse.json(errorBody('internal', 'Erro interno.'), { status: 500 }),
      ),
    );
    renderRoutes('/minha-conta');
    const region = await openSection();
    await userEvent.click(await within(region).findByRole('button', { name: 'Criar link' }));
    expect(
      await inToasts().findByText('Não foi possível criar o link. Tente novamente.'),
    ).toBeVisible();
    expect(within(region).queryByLabelText('Seu link da agenda')).not.toBeInTheDocument();
  });
});
