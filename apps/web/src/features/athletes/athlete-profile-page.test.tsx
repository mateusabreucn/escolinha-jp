import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  LEVEL,
  MODALITY,
  guardianUser,
  managementUser,
  mockCatalogs,
  mockGuardians,
  mockProfile,
  mockWrite,
  profile,
  selfUser,
} from './test-fixtures';
import { pick } from '@/test/select';

const PATH = `/atletas/${ATHLETE_ID}`;

beforeEach(() => {
  mockSession(managementUser);
  mockCatalogs();
  mockProfile();
  mockGuardians();
});

async function openTab(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('tab', { name }));
}

describe('Athlete profile', () => {
  it('shows the name, #001, the status and the tabs management may see', async () => {
    renderRoutes(PATH);

    expect(await screen.findByRole('heading', { level: 1, name: 'Maria Souza' })).toBeVisible();
    expect(screen.getByText('#001')).toBeInTheDocument();
    const tabs = screen.getByRole('tablist', { name: 'Seções do perfil' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual([
      'Dados',
      'Esporte',
      'Marcas',
      'Frequência',
      'Saúde',
      'Socioeconômico',
      'Responsáveis',
      'Documentos',
      'Histórico',
    ]);
    expect(screen.getByRole('tab', { name: 'Dados' })).toHaveAttribute('aria-selected', 'true');
  });

  it('shows the 404 state as "Atleta não encontrado"', async () => {
    server.use(
      http.get('*/api/athletes/:id', () =>
        HttpResponse.json(errorBody('not_found', 'Não encontrado.'), { status: 404 }),
      ),
    );
    renderRoutes(PATH);

    expect(await screen.findByText('Atleta não encontrado')).toBeVisible();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('shows an error with a retry when the profile cannot be loaded', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/athletes/:id', () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes(PATH);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar o atleta.',
    );
    mockProfile();
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Maria Souza' })).toBeVisible();
  });

  it('shows a loading state first', () => {
    renderRoutes(PATH);
    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');
  });
});

describe('Dados tab', () => {
  it('gives the image consent checkbox a touch target of at least 44 px (the whole row)', async () => {
    renderRoutes(PATH);

    const checkbox = await screen.findByLabelText('Autorizo o uso da imagem do atleta');
    const row = checkbox.closest('label');
    expect(row).toHaveClass('min-h-11', 'w-full');
  });

  it('lets management edit CPF and birth date, and sends only what changed', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('patch', '*/api/athletes/:id');
    renderRoutes(PATH);

    const cpf = await screen.findByLabelText('CPF');
    expect(cpf).not.toHaveAttribute('readonly');
    expect(cpf).toHaveValue('529.982.247-25');
    await user.clear(screen.getByLabelText('Telefone'));
    await user.type(screen.getByLabelText('Telefone'), '64991112222');
    fireEvent.change(screen.getByLabelText('Data de nascimento'), {
      target: { value: '2012-06-11' },
    });
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ phone: '64991112222', birthDate: '2012-06-11' });
    expect(await inToasts().findByRole('status')).toHaveTextContent('Dados salvos.');
  });

  it('does not send anything when nothing changed', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('patch', '*/api/athletes/:id');
    renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Salvar alterações' }));

    expect(await inToasts().findByText('Nenhuma alteração para salvar.')).toBeVisible();
    expect(bodies).toHaveLength(0);
  });

  it('shows CPF and birth date read-only to a guardian, and leaves them and the contact email out of the PATCH body', async () => {
    mockSession(guardianUser);
    const user = userEvent.setup();
    const bodies = mockWrite('patch', '*/api/athletes/:id');
    renderRoutes(PATH);

    const cpf = await screen.findByLabelText('CPF');
    expect(cpf).toHaveAttribute('readonly');
    expect(cpf).toHaveValue('529.982.247-25');
    expect(screen.getByLabelText('Data de nascimento')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('E-mail de contato')).toHaveAttribute('readonly');

    await user.clear(screen.getByLabelText('Telefone'));
    await user.type(screen.getByLabelText('Telefone'), '64991112222');
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ phone: '64991112222' });
    expect(bodies[0]).not.toHaveProperty('cpf');
    expect(bodies[0]).not.toHaveProperty('birthDate');
    expect(bodies[0]).not.toHaveProperty('contactEmail');
  });

  it('lets a guardian grant image consent for the minor', async () => {
    mockSession(guardianUser);
    const user = userEvent.setup();
    const bodies = mockWrite('patch', '*/api/athletes/:id');
    renderRoutes(PATH);

    await user.click(await screen.findByLabelText(/Autorizo o uso da imagem/));
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ imageConsent: true });
  });

  it('does not let a minor grant their own image consent, and never sends it as true', async () => {
    mockSession(selfUser);
    const user = userEvent.setup();
    const bodies = mockWrite('patch', '*/api/athletes/:id');
    renderRoutes(PATH);

    const consent = await screen.findByLabelText(/Autorizo o uso da imagem/);
    expect(consent).toBeDisabled();
    expect(screen.getByText(/menor de 18 anos.*responsável/i)).toBeVisible();
    // The athlete themself may change the contact email, so this field is open.
    expect(screen.getByLabelText('E-mail de contato')).not.toHaveAttribute('readonly');

    await user.clear(screen.getByLabelText('Telefone'));
    await user.type(screen.getByLabelText('Telefone'), '64991112222');
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ phone: '64991112222' });
  });

  it('lets an adult athlete grant their own image consent', async () => {
    mockSession(selfUser);
    mockProfile(profile({ birthDate: '1990-01-15', category: null }));
    const user = userEvent.setup();
    const bodies = mockWrite('patch', '*/api/athletes/:id');
    renderRoutes(PATH);

    const consent = await screen.findByLabelText(/Autorizo o uso da imagem/);
    expect(consent).toBeEnabled();
    await user.click(consent);
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ imageConsent: true });
  });

  it('lets a minor withdraw a consent a guardian gave', async () => {
    mockSession(selfUser);
    mockProfile(profile({ imageConsent: true }));
    const user = userEvent.setup();
    const bodies = mockWrite('patch', '*/api/athletes/:id');
    renderRoutes(PATH);

    const consent = await screen.findByLabelText(/Autorizo o uso da imagem/);
    expect(consent).toBeEnabled();
    expect(consent).toBeChecked();
    await user.click(consent);
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ imageConsent: false });
  });

  it('validates a changed field before sending it', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('patch', '*/api/athletes/:id');
    renderRoutes(PATH);

    const phone = await screen.findByLabelText('Telefone');
    await user.clear(phone);
    await user.type(phone, '123');
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    expect(await screen.findByText('Informe um telefone com DDD.')).toBeVisible();
    expect(phone).toHaveAccessibleDescription('Informe um telefone com DDD.');
    expect(bodies).toHaveLength(0);
  });

  it.each([
    ['locked_field', 'Você não pode alterar este campo.'],
    ['cpf_in_use', 'Este CPF já pertence a outro cadastro.'],
  ])(
    'shows the pt-BR message of the refusal %s and keeps what was typed',
    async (code, message) => {
      const user = userEvent.setup();
      mockWrite('patch', '*/api/athletes/:id', () =>
        HttpResponse.json(errorBody(code, message), { status: code === 'cpf_in_use' ? 409 : 403 }),
      );
      renderRoutes(PATH);

      const phone = await screen.findByLabelText('Telefone');
      await user.clear(phone);
      await user.type(phone, '64991112222');
      await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

      expect(await inToasts().findByRole('alert')).toHaveTextContent(message);
      expect(phone).toHaveValue('(64) 99111-2222');
    },
  );
});

describe('Esporte tab', () => {
  it('shows the computed category, the level, the modalities and the status', async () => {
    const user = userEvent.setup();
    renderRoutes(PATH);
    await openTab(user, 'Esporte');

    const panel = screen.getByRole('tabpanel', { name: 'Esporte' });
    expect(within(panel).getByText('Sub-14')).toBeVisible();
    expect(within(panel).getByText(/calculada pela data de nascimento/i)).toBeVisible();
    expect(within(panel).getByText('Iniciante')).toBeVisible();
    expect(within(panel).getByText('100 m')).toBeVisible();
    expect(within(panel).getByText('Ativo')).toBeVisible();
  });

  it('says so when no category fits or there is no modality', async () => {
    const user = userEvent.setup();
    mockProfile(profile({ category: null, technicalLevel: null, modalities: [] }));
    renderRoutes(PATH);
    await openTab(user, 'Esporte');

    expect(await screen.findByText('Nenhuma categoria para esta idade.')).toBeVisible();
    expect(screen.getByText('Nenhum nível definido.')).toBeVisible();
    expect(screen.getByText('Nenhuma modalidade ativa.')).toBeVisible();
  });

  it('changes the level through the dialog, sends the level and refreshes', async () => {
    const user = userEvent.setup();
    let current = profile();
    server.use(http.get('*/api/athletes/:id', () => HttpResponse.json(current)));
    const bodies = mockWrite('put', '*/api/athletes/:id/level', () => {
      current = profile({ technicalLevel: { id: LEVEL.advanced, name: 'Avançado' } });
      return HttpResponse.json(current);
    });
    renderRoutes(PATH);
    await openTab(user, 'Esporte');

    await user.click(await screen.findByRole('button', { name: 'Alterar nível' }));
    const dialog = await screen.findByRole('dialog', { name: 'Alterar nível técnico' });
    await pick(user, within(dialog).getByLabelText('Novo nível'), 'Avançado');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar nível' }));

    await waitFor(() => expect(bodies).toEqual([{ technicalLevelId: LEVEL.advanced }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('Avançado')).toBeVisible();
  });

  it('asks for confirmation before ending a modality', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('post', `*/api/athletes/:id/modalities/${MODALITY.m100}/end`);
    renderRoutes(PATH);
    await openTab(user, 'Esporte');

    await user.click(await screen.findByRole('button', { name: 'Encerrar 100 m' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Encerrar 100 m?' });
    expect(bodies).toHaveLength(0);

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(bodies).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Encerrar 100 m' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Encerrar modalidade',
      }),
    );
    await waitFor(() => expect(bodies).toHaveLength(1));
  });

  it('adds a modality that is not active yet', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('post', '*/api/athletes/:id/modalities', () =>
      HttpResponse.json(profile(), { status: 201 }),
    );
    renderRoutes(PATH);
    await openTab(user, 'Esporte');

    const select = await screen.findByLabelText('Adicionar modalidade');
    expect(within(select).queryByRole('option', { name: '100 m' })).not.toBeInTheDocument();
    await pick(user, select, 'Salto em distância');
    await user.click(screen.getByRole('button', { name: 'Adicionar' }));

    await waitFor(() => expect(bodies).toEqual([{ modalityId: MODALITY.jump }]));
  });

  it('shows the API message when the modality is already active', async () => {
    const user = userEvent.setup();
    mockWrite('post', '*/api/athletes/:id/modalities', () =>
      HttpResponse.json(
        errorBody('modality_already_active', 'O atleta já pratica esta modalidade.'),
        {
          status: 409,
        },
      ),
    );
    renderRoutes(PATH);
    await openTab(user, 'Esporte');

    await pick(user, await screen.findByLabelText('Adicionar modalidade'), 'Corridas');
    await user.click(screen.getByRole('button', { name: 'Adicionar' }));

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'O atleta já pratica esta modalidade.',
    );
  });

  it('changes the status through the dialog', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('put', '*/api/athletes/:id/status');
    renderRoutes(PATH);
    await openTab(user, 'Esporte');

    await user.click(await screen.findByRole('button', { name: 'Alterar situação' }));
    const dialog = await screen.findByRole('dialog', { name: 'Alterar situação' });
    await pick(user, within(dialog).getByLabelText('Nova situação'), 'Afastado');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar situação' }));

    await waitFor(() => expect(bodies).toEqual([{ status: 'on_leave' }]));
  });

  it('hides every sport action from a guardian', async () => {
    mockSession(guardianUser);
    const user = userEvent.setup();
    renderRoutes(PATH);
    await openTab(user, 'Esporte');

    const panel = await screen.findByRole('tabpanel', { name: 'Esporte' });
    expect(within(panel).getByText('Sub-14')).toBeVisible();
    expect(within(panel).queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('Histórico tab', () => {
  it.each([
    ['a guardian', guardianUser],
    ['the athlete themself', selfUser],
  ])('is hidden from %s', async (_who, person) => {
    mockSession(person);
    renderRoutes(PATH);

    await screen.findByRole('heading', { level: 1, name: 'Maria Souza' });
    expect(screen.queryByRole('tab', { name: 'Histórico' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Dados',
      'Esporte',
      'Marcas',
      'Frequência',
      'Saúde',
      'Socioeconômico',
      'Responsáveis',
      'Documentos',
    ]);
  });

  it('lists the entries with pt-BR labels, never the raw action codes', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/athletes/:id/history', () =>
        HttpResponse.json({
          nextCursor: null,
          entries: [
            {
              id: 2,
              createdAt: '2026-11-25T14:30:00.000Z',
              action: 'athlete.level_change',
              entity: 'athlete',
              entityId: ATHLETE_ID,
              actor: { userId: 'user-management', fullName: 'Mara Gestora' },
              changes: [{ kind: 'changed', field: 'technicalLevelId', before: 'a', after: 'b' }],
            },
            {
              id: 1,
              createdAt: '2026-11-20T12:00:00.000Z',
              action: 'athlete.some_future_action',
              entity: 'athlete',
              entityId: ATHLETE_ID,
              actor: null,
              changes: [],
            },
          ],
        }),
      ),
    );
    renderRoutes(PATH);
    await openTab(user, 'Histórico');

    const list = await screen.findByRole('list', { name: 'Histórico' });
    expect(within(list).getByText('Nível alterado')).toBeVisible();
    expect(within(list).getByText('Mara Gestora')).toBeVisible();
    expect(within(list).getByText('Alteração registrada')).toBeVisible();
    expect(within(list).getByText('Sistema')).toBeVisible();
    expect(list.textContent).not.toMatch(/athlete\.|level_change|technicalLevelId/);
  });

  it('loads older entries on request', async () => {
    const user = userEvent.setup();
    const cursors: (string | null)[] = [];
    server.use(
      http.get('*/api/athletes/:id/history', ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        cursors.push(cursor);
        return HttpResponse.json(
          cursor === null
            ? { nextCursor: 'abc', entries: [{ ...entry(2, 'athlete.status_change') }] }
            : { nextCursor: null, entries: [{ ...entry(1, 'athlete.create') }] },
        );
      }),
    );
    renderRoutes(PATH);
    await openTab(user, 'Histórico');

    expect(await screen.findByText('Situação do atleta alterada')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Ver registros anteriores' }));
    expect(await screen.findByText('Atleta cadastrado')).toBeVisible();
    expect(cursors).toEqual([null, 'abc']);
    expect(screen.queryByRole('button', { name: 'Ver registros anteriores' })).toBeNull();
  });

  it('shows an empty state', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/athletes/:id/history', () =>
        HttpResponse.json({ entries: [], nextCursor: null }),
      ),
    );
    renderRoutes(PATH);
    await openTab(user, 'Histórico');

    expect(await screen.findByText('Nenhum registro ainda.')).toBeVisible();
  });
});

function entry(id: number, action: string) {
  return {
    id,
    createdAt: '2026-11-25T14:30:00.000Z',
    action,
    entity: 'athlete',
    entityId: ATHLETE_ID,
    actor: { userId: 'user-management', fullName: 'Mara Gestora' },
    changes: [],
  };
}
