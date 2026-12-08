import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  coachView,
  EVENT_ID,
  fullView,
  managementUser,
  mockCategories,
  mockEvent,
  mockList,
  mockWrite,
  useFixedToday,
} from './test-fixtures';

useFixedToday();

async function open(event = fullView() as Parameters<typeof mockEvent>[0]) {
  mockSession(event.view === 'coach' ? coachUser : managementUser);
  mockCategories();
  mockEvent(event);
  const rendered = renderRoutes(`/eventos/${EVENT_ID}`);
  await screen.findByRole('heading', { level: 1, name: event.title });
  return { ...rendered, user: userEvent.setup() };
}

describe('/eventos/:id Detalhes', () => {
  it('shows the event data in Rio Verde time', async () => {
    await open();
    expect(screen.getByRole('tab', { name: 'Detalhes' })).toHaveAttribute('aria-selected', 'true');
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByText('10/12/2026 08:00 a 12/12/2026 18:00')).toBeVisible();
    expect(within(panel).getByText('Estádio Olímpico, Goiânia, GO')).toBeVisible();
    expect(within(panel).getByText(/Levar uniforme\./)).toBeVisible();
    expect(within(panel).getByText('Estadual')).toBeVisible();
    expect(within(panel).getByText('Federação Goiana')).toBeVisible();
    expect(await within(panel).findByText('Sub-14')).toBeVisible();
    expect(within(panel).getByText('12 participantes')).toBeVisible();
    expect(screen.getByText('Competição', { selector: 'span' })).toBeVisible();
    expect(screen.getByText('Exclusivo', { selector: 'span' })).toBeVisible();
  });

  it('links the information, the template and the Google calendar', async () => {
    await open();
    const info = screen.getByRole('link', { name: /Informações/ });
    expect(info).toHaveAttribute('href', 'https://example.org/copa');
    expect(info).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.queryByRole('link', { name: /Resultados/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Baixar modelo de autorização/ })).toHaveAttribute(
      'href',
      expect.stringContaining(`/api/events/${EVENT_ID}/template`),
    );
    const google = new URL(
      screen.getByRole('link', { name: /Adicionar ao Google Agenda/ }).getAttribute('href') ?? '',
    );
    expect(google.host).toBe('calendar.google.com');
    expect(google.searchParams.get('dates')).toBe('20261210T110000Z/20261212T210000Z');
    expect(google.searchParams.get('details')).toBe(
      `${window.location.origin}/eventos/${EVENT_ID}`,
    );
    expect(google.toString()).not.toContain('uniforme');
  });

  it('says when there is no template', async () => {
    await open(fullView({ templateAvailable: false }));
    expect(screen.getByText('Modelo não disponível')).toBeVisible();
    expect(screen.queryByRole('link', { name: /Baixar modelo/ })).toBeNull();
  });

  it('offers management what the server allows', async () => {
    await open(fullView({ canDelete: true }));
    expect(screen.getByRole('link', { name: 'Editar evento' })).toHaveAttribute(
      'href',
      `/eventos/${EVENT_ID}/editar`,
    );
    expect(screen.getByRole('button', { name: 'Cancelar evento' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Excluir evento' })).toBeVisible();
  });

  it('hides each action the server refuses, one by one', async () => {
    await open(fullView({ canEdit: true, canCancel: true, canDelete: false }));
    expect(screen.getByRole('button', { name: 'Cancelar evento' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Excluir evento' })).toBeNull();
  });

  it('follows the server flags, not the role', async () => {
    await open(fullView({ canEdit: false, canCancel: false, canDelete: false }));
    expect(screen.queryByRole('link', { name: 'Editar evento' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancelar evento' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Excluir evento' })).toBeNull();
  });

  it('shows a coach no management action', async () => {
    await open(coachView());
    expect(screen.queryByRole('link', { name: 'Editar evento' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancelar evento' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Excluir evento' })).toBeNull();
    expect(screen.getByRole('link', { name: /Adicionar ao Google Agenda/ })).toBeVisible();
  });

  it('shows a cancelled event with its reason', async () => {
    await open(
      fullView({
        cancelledAt: '2026-12-02T12:00:00.000Z',
        cancelReason: 'Chuva forte',
        canEdit: false,
        canCancel: false,
      }),
    );
    expect(screen.getByText('Cancelado')).toBeVisible();
    expect(screen.getByText('Chuva forte')).toBeVisible();
  });

  it('cancels with a reason', async () => {
    const cancelled = fullView({
      cancelledAt: '2026-12-08T15:00:00.000Z',
      cancelReason: 'Chuva forte',
      canEdit: false,
      canCancel: false,
    });
    const bodies = mockWrite('post', '*/api/events/:id/cancel', () => HttpResponse.json(cancelled));
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Cancelar evento' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Cancelar "Copa Goiás"?' });
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar cancelamento' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Informe o motivo.');
    expect(bodies).toEqual([]);

    await user.type(within(dialog).getByLabelText('Motivo do cancelamento'), '  Chuva forte ');
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar cancelamento' }));
    expect(await screen.findByText('Chuva forte')).toBeVisible();
    expect(bodies).toEqual([{ reason: 'Chuva forte' }]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('deletes after a confirmation and returns to the list', async () => {
    const bodies = mockWrite(
      'delete',
      '*/api/events/:id',
      () => new HttpResponse(null, { status: 204 }),
    );
    const { user, router } = await open(fullView({ canDelete: true, participantCount: 0 }));
    mockList([]);
    await user.click(screen.getByRole('button', { name: 'Excluir evento' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Excluir "Copa Goiás"?' });
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/eventos'));
    expect(bodies).toHaveLength(1);
  });

  it('explains a delete the API refuses', async () => {
    mockWrite('delete', '*/api/events/:id', () =>
      HttpResponse.json(
        errorBody(
          'event_has_participants',
          'Este evento tem atletas. Cancele o evento em vez de excluir.',
        ),
        { status: 409 },
      ),
    );
    const { user } = await open(fullView({ canDelete: true }));
    await user.click(screen.getByRole('button', { name: 'Excluir evento' }));
    const dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Este evento tem atletas. Cancele o evento em vez de excluir.',
    );
  });

  it('says an event that does not exist was not found', async () => {
    mockSession(managementUser);
    server.use(
      http.get('*/api/events/:id', () =>
        HttpResponse.json(errorBody('event_not_found', 'Evento não encontrado.'), { status: 404 }),
      ),
    );
    renderRoutes(`/eventos/${EVENT_ID}`);
    expect(await screen.findByText('Evento não encontrado.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Voltar aos eventos' })).toBeVisible();
  });

  it('shows loading and an error that can be tried again', async () => {
    mockSession(managementUser);
    mockCategories();
    server.use(http.get('*/api/events/:id', () => new HttpResponse(null, { status: 500 })));
    renderRoutes(`/eventos/${EVENT_ID}`);
    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');
    expect(await screen.findByText('Não foi possível carregar o evento.')).toBeVisible();
    mockEvent(fullView());
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Copa Goiás' })).toBeVisible();
  });
});
