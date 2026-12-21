import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { useNativeMultipart } from '@/test/native-multipart';
import { inToasts, renderRoutes } from '@/test/render-routes';
import {
  CATEGORY_14,
  CATEGORY_16,
  EVENT_ID,
  fullView,
  managementUser,
  mockCategories,
  mockEvent,
  mockWrite,
  useFixedToday,
} from './test-fixtures';
import { pick } from '@/test/select';

useFixedToday();
useNativeMultipart();

const set = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function openNew() {
  mockSession(managementUser);
  mockCategories();
  const rendered = renderRoutes('/eventos/novo');
  await screen.findByLabelText('Título');
  return { ...rendered, user: userEvent.setup() };
}

async function openEdit(event = fullView()) {
  mockSession(managementUser);
  mockCategories();
  mockEvent(event);
  const rendered = renderRoutes(`/eventos/${EVENT_ID}/editar`);
  await screen.findByLabelText('Título');
  return { ...rendered, user: userEvent.setup() };
}

const created = () => HttpResponse.json(fullView(), { status: 201 });
const saved = () => HttpResponse.json(fullView());

describe('/eventos/novo', () => {
  it('shows the competition fields only for competitions', async () => {
    const { user } = await openNew();
    expect(screen.queryByRole('group', { name: 'Competição' })).toBeNull();
    expect(screen.queryByLabelText('Nível')).toBeNull();

    await pick(user, screen.getByLabelText('Tipo'), 'Competição');
    const competition = screen.getByRole('group', { name: 'Competição' });
    expect(within(competition).getByLabelText('Nível')).toBeVisible();
    expect(within(competition).getByLabelText('Organizador')).toBeVisible();
    expect(await within(competition).findByLabelText('Sub-14')).toBeVisible();

    await pick(user, screen.getByLabelText('Tipo'), 'Reunião');
    expect(screen.queryByRole('group', { name: 'Competição' })).toBeNull();
  });

  it('enables "Mostrar no site" only for an open event and starts exclusive', async () => {
    const { user } = await openNew();
    expect(screen.getByLabelText('Exclusivo')).toBeChecked();
    expect(screen.getByLabelText('Mostrar no site')).toBeDisabled();
    expect(screen.getByLabelText('Conta na frequência')).not.toBeChecked();
    expect(screen.getByLabelText('Conta na frequência')).toHaveAccessibleDescription(
      'Só pode ser alterado até o último dia do evento.',
    );

    await user.click(screen.getByLabelText('Aberto'));
    expect(screen.getByLabelText('Mostrar no site')).toBeEnabled();
    await user.click(screen.getByLabelText('Mostrar no site'));
    await user.click(screen.getByLabelText('Exclusivo'));
    expect(screen.getByLabelText('Mostrar no site')).toBeDisabled();
    expect(screen.getByLabelText('Mostrar no site')).not.toBeChecked();
  });

  it('ends two hours after it starts until the end is typed', async () => {
    await openNew();
    set('Data de início', '2026-12-31');
    set('Hora de início', '23:00');
    expect(screen.getByLabelText('Data de término')).toHaveValue('01/01/2027');
    expect(screen.getByLabelText('Hora de término')).toHaveValue('01:00');

    set('Hora de término', '02:00');
    set('Hora de início', '22:00');
    expect(screen.getByLabelText('Hora de término')).toHaveValue('02:00');
  });

  it('creates a competition with times read as Rio Verde time', async () => {
    const bodies = mockWrite('post', '*/api/events', created);
    const { user, router } = await openNew();
    mockEvent(fullView());

    await user.type(screen.getByLabelText('Título'), 'Copa Goiás');
    await pick(user, screen.getByLabelText('Tipo'), 'Competição');
    set('Data de início', '2026-12-31');
    set('Hora de início', '23:30');
    set('Data de término', '2027-01-02');
    set('Hora de término', '18:00');
    await user.type(screen.getByLabelText('Local'), 'Estádio');
    await pick(user, screen.getByLabelText('UF'), 'GO');
    await pick(user, screen.getByLabelText('Nível'), 'Estadual');
    await user.click(await screen.findByLabelText('Sub-14'));
    await user.type(screen.getByLabelText('Link de informações'), 'https://example.org/a');
    await user.click(screen.getByRole('button', { name: 'Criar evento' }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/eventos/${EVENT_ID}`));
    expect(bodies).toEqual([
      {
        title: 'Copa Goiás',
        type: 'external_competition',
        access: 'exclusive',
        startsAt: '2027-01-01T02:30:00.000Z',
        endsAt: '2027-01-02T21:00:00.000Z',
        location: 'Estádio',
        city: null,
        state: 'GO',
        description: null,
        infoUrl: 'https://example.org/a',
        resultsUrl: null,
        level: 'state',
        organizerName: null,
        categoryIds: [CATEGORY_14],
        countsForAttendance: false,
        requiresTravelAuthorization: false,
        showOnWebsite: false,
      },
    ]);
  });

  it('points at what is missing or wrong and sends nothing', async () => {
    const bodies = mockWrite('post', '*/api/events', created);
    const { user } = await openNew();
    await user.click(screen.getByRole('button', { name: 'Criar evento' }));
    expect(screen.getByLabelText('Título')).toHaveAccessibleDescription('Informe o título.');
    expect(screen.getByLabelText('Tipo')).toHaveAccessibleDescription('Escolha o tipo.');
    expect(screen.getByLabelText('Data de início')).toHaveAccessibleDescription(
      'Informe a data e a hora de início.',
    );

    await user.type(screen.getByLabelText('Título'), 'Festa');
    await pick(user, screen.getByLabelText('Tipo'), 'Confraternização');
    set('Data de início', '2026-12-20');
    set('Hora de início', '10:00');
    set('Data de término', '2026-12-20');
    set('Hora de término', '09:00');
    await user.type(screen.getByLabelText('Link de resultados'), 'http://example.org');
    await user.click(screen.getByRole('button', { name: 'Criar evento' }));
    expect(screen.getByLabelText('Data de término')).toHaveAccessibleDescription(
      'O evento deve terminar depois de começar.',
    );
    expect(screen.getByLabelText('Link de resultados')).toHaveAccessibleDescription(
      'Use um endereço que comece com https://.',
    );

    set('Data de término', '2027-01-20');
    await user.click(screen.getByRole('button', { name: 'Criar evento' }));
    expect(screen.getByLabelText('Data de término')).toHaveAccessibleDescription(
      'Um evento pode durar no máximo 14 dias.',
    );
    expect(bodies).toEqual([]);
  });

  it('keeps what was typed when the API refuses', async () => {
    mockWrite('post', '*/api/events', () =>
      HttpResponse.json(errorBody('category_not_found', 'Categoria não encontrada.'), {
        status: 400,
      }),
    );
    const { user } = await openNew();
    await user.type(screen.getByLabelText('Título'), 'Reunião de pais');
    await pick(user, screen.getByLabelText('Tipo'), 'Reunião');
    set('Data de início', '2026-12-20');
    set('Hora de início', '19:00');
    await user.click(screen.getByRole('button', { name: 'Criar evento' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Categoria não encontrada.');
    expect(screen.getByLabelText('Título')).toHaveValue('Reunião de pais');
  });

  it('sends the chosen template after creating the event', async () => {
    mockWrite('post', '*/api/events', created);
    const uploads: string[] = [];
    server.use(
      http.put('*/api/events/:id/template', async ({ request, params }) => {
        const file = (await request.formData()).get('file') as File;
        uploads.push(`${params.id as string} ${file.name}`);
        return HttpResponse.json(fullView());
      }),
    );
    const { user, router } = await openNew();
    mockEvent(fullView());
    await user.type(screen.getByLabelText('Título'), 'Viagem');
    await pick(user, screen.getByLabelText('Tipo'), 'Outro');
    set('Data de início', '2026-12-20');
    set('Hora de início', '08:00');
    expect(screen.queryByLabelText('Escolher modelo (PDF)')).toBeNull();
    await user.click(screen.getByLabelText('Exige autorização de viagem'));
    await user.upload(
      screen.getByLabelText('Escolher modelo (PDF)'),
      new File(['%PDF'], 'termo.pdf', { type: 'application/pdf' }),
    );
    expect(screen.getByText('termo.pdf')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Criar evento' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/eventos/${EVENT_ID}`));
    expect(uploads).toEqual([`${EVENT_ID} termo.pdf`]);
  });

  it('goes to the created event and says so when only the template failed', async () => {
    const bodies = mockWrite('post', '*/api/events', created);
    server.use(
      http.put('*/api/events/:id/template', () =>
        HttpResponse.json(errorBody('rate_limited', 'Muitas tentativas.'), { status: 429 }),
      ),
    );
    const { user, router } = await openNew();
    mockEvent(fullView());
    await user.type(screen.getByLabelText('Título'), 'Viagem');
    await pick(user, screen.getByLabelText('Tipo'), 'Outro');
    set('Data de início', '2026-12-20');
    set('Hora de início', '08:00');
    await user.click(screen.getByLabelText('Exige autorização de viagem'));
    await user.upload(
      screen.getByLabelText('Escolher modelo (PDF)'),
      new File(['%PDF'], 'termo.pdf', { type: 'application/pdf' }),
    );
    await user.click(screen.getByRole('button', { name: 'Criar evento' }));
    expect(
      await inToasts().findByText(
        'O evento foi salvo, mas o modelo não foi enviado. Tente de novo em "Editar evento".',
      ),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe(`/eventos/${EVENT_ID}`);
    expect(bodies).toHaveLength(1);
  });

  it('refuses a coach', async () => {
    mockSession(coachUser);
    renderRoutes('/eventos/novo');
    expect(await screen.findByText('Você não tem permissão para ver isto.')).toBeVisible();
    expect(screen.queryByLabelText('Título')).toBeNull();
  });
});

describe('/eventos/:id/editar', () => {
  it('fills the form with the event in Rio Verde time', async () => {
    await openEdit();
    expect(screen.getByLabelText('Título')).toHaveValue('Copa Goiás');
    expect(screen.getByLabelText('Data de início')).toHaveValue('10/12/2026');
    expect(screen.getByLabelText('Hora de início')).toHaveValue('08:00');
    expect(screen.getByLabelText('Data de término')).toHaveValue('12/12/2026');
    expect(screen.getByLabelText('Hora de término')).toHaveValue('18:00');
    expect(screen.getByLabelText('Nível')).toHaveValue('state');
    expect(await screen.findByLabelText('Sub-14')).toBeChecked();
  });

  it('sends only the categories when only they changed', async () => {
    const bodies = mockWrite('patch', '*/api/events/:id', saved);
    const { user, router } = await openEdit();
    await user.click(await screen.findByLabelText('Sub-16'));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/eventos/${EVENT_ID}`));
    expect(bodies).toEqual([{ categoryIds: [CATEGORY_14, CATEGORY_16] }]);
  });

  it('sends null to clear optional fields', async () => {
    const bodies = mockWrite('patch', '*/api/events/:id', saved);
    const { user } = await openEdit();
    await user.clear(screen.getByLabelText('Local'));
    await pick(user, screen.getByLabelText('UF'), 'Não informada');
    await user.clear(screen.getByLabelText('Link de informações'));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ location: null, state: null, infoUrl: null });
  });

  it('sends a changed link', async () => {
    const bodies = mockWrite('patch', '*/api/events/:id', saved);
    const { user } = await openEdit();
    await user.type(screen.getByLabelText('Link de resultados'), 'https://example.org/r');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(bodies).toEqual([{ resultsUrl: 'https://example.org/r' }]));
  });

  it('clears the competition fields when the type changes', async () => {
    const bodies = mockWrite('patch', '*/api/events/:id', saved);
    const { user } = await openEdit();
    await pick(user, screen.getByLabelText('Tipo'), 'Reunião');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      type: 'meeting',
      level: null,
      organizerName: null,
      categoryIds: [],
    });
  });

  it('takes the event off the site when it turns exclusive', async () => {
    const bodies = mockWrite('patch', '*/api/events/:id', saved);
    const { user } = await openEdit(fullView({ access: 'open', showOnWebsite: true }));
    await user.click(screen.getByLabelText('Exclusivo'));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(bodies).toEqual([{ access: 'exclusive', showOnWebsite: false }]));
  });

  it('sends no PATCH when nothing changed', async () => {
    const bodies = mockWrite('patch', '*/api/events/:id', saved);
    const { user, router } = await openEdit();
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/eventos/${EVENT_ID}`));
    expect(bodies).toEqual([]);
  });

  it('locks "Conta na frequência" after the last day', async () => {
    const bodies = mockWrite('patch', '*/api/events/:id', saved);
    const { user } = await openEdit(
      fullView({ canChangeAttendance: false, countsForAttendance: true }),
    );
    expect(screen.getByLabelText('Conta na frequência')).toBeDisabled();
    expect(screen.getByLabelText('Conta na frequência')).toBeChecked();
    await user.type(screen.getByLabelText('Cidade'), ' e região');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(bodies).toEqual([{ city: 'Goiânia e região' }]));
  });

  it('does not edit a cancelled event', async () => {
    mockSession(managementUser);
    mockEvent(
      fullView({
        cancelledAt: '2026-12-02T12:00:00.000Z',
        canEdit: false,
        canCancel: false,
        canChangeAttendance: false,
      }),
    );
    renderRoutes(`/eventos/${EVENT_ID}/editar`);
    expect(
      await screen.findByText('Este evento foi cancelado e não pode ser editado.'),
    ).toBeVisible();
    expect(screen.queryByLabelText('Título')).toBeNull();
  });
});

describe('the warning about approved authorizations (M7-D11)', () => {
  const WARNING = 'Este evento tem autorizações aprovadas. Confira se o termo ainda vale.';
  const approved = () => fullView({ hasApprovedAuthorizations: true });

  it.each([
    ['Data de início', '2026-12-09'],
    ['Hora de início', '07:00'],
    ['Data de término', '2026-12-13'],
    ['Hora de término', '19:00'],
    ['Local', 'Outro estádio'],
    ['Cidade', 'Anápolis'],
  ])('shows when "%s" changes, and goes away when it is put back', async (label, value) => {
    await openEdit(approved());
    expect(screen.queryByText(WARNING)).toBeNull();
    const before = screen.getByLabelText<HTMLInputElement>(label).value;
    set(label, value);
    expect(screen.getByText(WARNING)).toBeVisible();
    set(label, before);
    expect(screen.queryByText(WARNING)).toBeNull();
  });

  it('shows when "UF" changes, and goes away when it is put back', async () => {
    const { user } = await openEdit(approved());
    expect(screen.queryByText(WARNING)).toBeNull();
    const field = screen.getByLabelText('UF');
    const before = field.getAttribute('value') ?? '';
    await pick(user, field, 'MG');
    expect(screen.getByText(WARNING)).toBeVisible();
    await pick(user, field, before);
    expect(screen.queryByText(WARNING)).toBeNull();
  });

  it('does not show when only the title changes', async () => {
    await openEdit(approved());
    set('Título', 'Copa Goiás 2026');
    expect(screen.queryByText(WARNING)).toBeNull();
  });

  it('does not show without an approved authorization', async () => {
    await openEdit();
    set('Cidade', 'Anápolis');
    expect(screen.queryByText(WARNING)).toBeNull();
  });

  it('does not stop the change from being saved', async () => {
    const bodies = mockWrite('patch', '*/api/events/:id', saved);
    const { user } = await openEdit(approved());
    set('Cidade', 'Anápolis');
    expect(screen.getByText(WARNING)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(bodies).toEqual([{ city: 'Anápolis' }]));
  });
});
