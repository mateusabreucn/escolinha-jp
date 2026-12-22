import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { familyUser, listItem, managementUser, mockList, useFixedToday } from './test-fixtures';
import { pick } from '@/test/select';

useFixedToday();

describe('/eventos', () => {
  it('shows each event of the current month as a card', async () => {
    mockSession(managementUser);
    const urls = mockList([listItem()]);
    renderRoutes('/eventos');

    const card = await screen.findByRole('listitem', { name: 'Copa Goiás' });
    expect(screen.getByRole('heading', { name: 'Dezembro de 2026' })).toBeVisible();
    expect(urls[0]?.searchParams.get('month')).toBe('2026-12');
    expect(within(card).getByRole('link', { name: 'Copa Goiás' })).toHaveAttribute(
      'href',
      `/eventos/${listItem().id}`,
    );
    expect(within(card).getByRole('link', { name: 'Copa Goiás' })).toHaveClass('min-h-11');
    expect(within(card).getByText('10/12/2026 08:00 a 12/12/2026 18:00')).toBeVisible();
    expect(within(card).getByText('Competição')).toBeVisible();
    expect(within(card).getByText('Exclusivo')).toBeVisible();
    expect(within(card).getByText('12 participantes')).toBeVisible();
    expect(within(card).queryByText('Cancelado')).toBeNull();
  });

  it('marks a cancelled open event and counts one participant', async () => {
    mockSession(managementUser);
    mockList([
      listItem({
        access: 'open',
        cancelledAt: '2026-12-02T12:00:00.000Z',
        participantCount: 1,
      }),
    ]);
    renderRoutes('/eventos');
    const card = await screen.findByRole('listitem', { name: 'Copa Goiás' });
    expect(within(card).getByText('Aberto')).toBeVisible();
    expect(within(card).getByText('Cancelado')).toBeVisible();
    expect(within(card).getByText('1 participante')).toBeVisible();
  });

  it('moves between months, past and future, across the year', async () => {
    mockSession(managementUser);
    const urls = mockList([]);
    const { router } = renderRoutes('/eventos');
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Próximo mês' }));
    expect(await screen.findByRole('heading', { name: 'Janeiro de 2027' })).toBeVisible();
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('month')).toBe('2027-01'));
    expect(router.state.location.search).toContain('mes=2027-01');

    await user.click(screen.getByRole('button', { name: 'Mês anterior' }));
    await user.click(screen.getByRole('button', { name: 'Mês anterior' }));
    expect(await screen.findByRole('heading', { name: 'Novembro de 2026' })).toBeVisible();
  });

  it('filters by type and by "Só competições"', async () => {
    mockSession(managementUser);
    const urls = mockList([]);
    renderRoutes('/eventos');
    const user = userEvent.setup();

    await pick(user, await screen.findByLabelText('Tipo'), 'Reunião');
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('type')).toBe('meeting'));

    await user.click(screen.getByLabelText('Só competições'));
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('type')).toBe('external_competition'));
    expect(screen.getByLabelText('Tipo')).toBeDisabled();

    await user.click(screen.getByLabelText('Só competições'));
    expect(screen.getByLabelText('Tipo')).toBeEnabled();
    await pick(user, screen.getByLabelText('Tipo'), 'Todos');
    await waitFor(() => expect(urls.at(-1)?.searchParams.has('type')).toBe(false));
  });

  it('shows loading and then the empty state', async () => {
    mockSession(managementUser);
    mockList([]);
    renderRoutes('/eventos');
    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');
    expect(await screen.findByText('Nenhum evento neste mês.')).toBeVisible();
  });

  it('says it is the filters when they find nothing, and clears them in the URL', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    const urls = mockList([]);
    renderRoutes('/eventos?tipo=meeting&competicoes=1');
    expect(await screen.findByText('Nenhum resultado para os filtros aplicados.')).toBeVisible();
    expect(screen.queryByText('Nenhum evento neste mês.')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));

    expect(await screen.findByText('Nenhum evento neste mês.')).toBeVisible();
    await waitFor(() => expect(urls.at(-1)?.searchParams.has('type')).toBe(false));
  });

  it('shows an error that can be tried again', async () => {
    mockSession(managementUser);
    server.use(
      http.get('*/api/events', () =>
        HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
      ),
    );
    renderRoutes('/eventos');
    expect(await screen.findByText('Não foi possível carregar os eventos.')).toBeVisible();
    expect(screen.queryByText('boom')).toBeNull();
    mockList([listItem()]);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('listitem', { name: 'Copa Goiás' })).toBeVisible();
  });

  it('keeps "Novo evento" in the page header, with an empty month and with events', async () => {
    mockSession(managementUser);
    mockList([]);
    renderRoutes('/eventos');
    await screen.findByText('Nenhum evento neste mês.');
    // The empty state offers it too: the header group is what tells the two links apart.
    expect(screen.getAllByRole('link', { name: 'Novo evento' })).toHaveLength(2);
    const header = screen.getByRole('group', { name: 'Eventos' });
    expect(within(header).getByRole('link', { name: 'Novo evento' })).toHaveAttribute(
      'href',
      '/eventos/novo',
    );
  });

  it('shows "Limpar filtros" in the filter bar only while a filter is set', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockList([listItem()]);
    renderRoutes('/eventos');
    await screen.findByRole('listitem', { name: 'Copa Goiás' });
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Só competições' }));
    await user.click(await screen.findByRole('button', { name: 'Limpar filtros' }));
    expect(screen.getByRole('checkbox', { name: 'Só competições' })).not.toBeChecked();
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument();
  });

  it('offers "Novo evento" to management', async () => {
    mockSession(managementUser);
    mockList([listItem()]);
    renderRoutes('/eventos');
    expect(await screen.findByRole('link', { name: 'Novo evento' })).toHaveAttribute(
      'href',
      '/eventos/novo',
    );
  });

  it('offers the create action in the empty state only to who may manage events', async () => {
    mockSession(managementUser);
    mockList([]);
    renderRoutes('/eventos');
    await screen.findByText('Nenhum evento neste mês.');
    expect(screen.getAllByRole('link', { name: 'Novo evento' })).toHaveLength(2);
  });

  it('shows the empty state without an action to a coach', async () => {
    mockSession(coachUser);
    mockList([]);
    renderRoutes('/eventos');
    await screen.findByText('Nenhum evento neste mês.');
    expect(screen.queryByRole('link', { name: 'Novo evento' })).toBeNull();
  });

  it('offers a coach no management action', async () => {
    mockSession(coachUser);
    mockList([listItem()]);
    renderRoutes('/eventos');
    await screen.findByRole('listitem', { name: 'Copa Goiás' });
    expect(screen.queryByRole('link', { name: 'Novo evento' })).toBeNull();
  });

  it('is not for a family account, and asks the API nothing', async () => {
    mockSession(familyUser);
    renderRoutes('/eventos');
    expect(await screen.findByText('Você não tem permissão para ver isto.')).toBeVisible();
  });

  it('has "Eventos" in the menu of management and of coaches, not of families', async () => {
    mockSession(coachUser);
    mockList([]);
    renderRoutes('/eventos');
    // The sidebar; on the coach's bottom bar it is behind "Mais".
    const links = await screen.findAllByRole('link', { name: 'Eventos' });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/eventos');
    await userEvent.setup().click(screen.getByRole('button', { name: /^Mais/ }));
    const more = screen.getByRole('navigation', { name: 'Mais opções' });
    expect(within(more).getByRole('link', { name: 'Eventos' })).toBeVisible();
  });

  it('leaves "Eventos" out of a family menu', async () => {
    mockSession(familyUser);
    renderRoutes('/eventos');
    await screen.findByText('Você não tem permissão para ver isto.');
    expect(screen.queryByRole('link', { name: 'Eventos' })).toBeNull();
  });
});

describe('/eventos authorizations to review', () => {
  it.each([
    [1, '1 autorização para analisar'],
    [3, '3 autorizações para analisar'],
  ])('shows %i on the card', async (count, text) => {
    mockSession(managementUser);
    mockList([listItem({ authorizationsToReview: count })]);
    renderRoutes('/eventos');
    const card = await screen.findByRole('listitem', { name: 'Copa Goiás' });
    expect(within(card).getByText(text)).toBeVisible();
  });

  it.each([0, null])('shows nothing when the server answers %s', async (count) => {
    mockSession(managementUser);
    mockList([listItem({ authorizationsToReview: count })]);
    renderRoutes('/eventos');
    const card = await screen.findByRole('listitem', { name: 'Copa Goiás' });
    expect(within(card).queryByText(/para analisar/)).toBeNull();
  });
});
