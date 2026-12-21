import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  GUARDIAN_PERSON,
  guardian,
  guardianUser,
  managementUser,
  mockCatalogs,
  mockGuardians,
  mockHealth,
  mockProfile,
  mockSocioeconomic,
  mockWrite,
  selfUser,
} from './test-fixtures';
import { pick } from '@/test/select';

const PATH = `/atletas/${ATHLETE_ID}`;
const BASE = `/api/athletes/${ATHLETE_ID}/guardians`;

const father = guardian({
  personId: GUARDIAN_PERSON.father,
  fullName: 'Carlos Souza',
  relationship: 'father',
  isPrimary: false,
  loginStatus: 'none',
  phone: null,
  contactEmail: 'carlos@example.com',
});

beforeEach(() => {
  mockSession(managementUser);
  mockCatalogs();
  mockProfile();
  mockHealth();
  mockSocioeconomic();
  mockGuardians([guardian(), father]);
});

async function openGuardians(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('tab', { name: 'Responsáveis' }));
  return screen.findByRole('list', { name: 'Responsáveis' });
}

function card(list: HTMLElement, name: string) {
  return within(list).getByRole('listitem', { name });
}

describe('Responsáveis tab: reading', () => {
  it('lists each guardian with relationship, primary badge and login status', async () => {
    const user = userEvent.setup();
    renderRoutes(PATH);
    const list = await openGuardians(user);

    const mother = card(list, 'Joana Souza');
    expect(within(mother).getByText('Mãe')).toBeInTheDocument();
    expect(within(mother).getByText('Principal')).toBeInTheDocument();
    expect(within(mother).getByText('Acesso ativo')).toBeInTheDocument();
    expect(within(mother).getByText('(64) 98888-7777')).toBeInTheDocument();
    expect(within(mother).getByText('joana@example.com')).toBeInTheDocument();

    const dad = card(list, 'Carlos Souza');
    expect(within(dad).queryByText('Principal')).not.toBeInTheDocument();
    expect(within(dad).getByText('Sem acesso')).toBeInTheDocument();
  });

  it.each([
    ['invited', 'Convite enviado'],
    ['inactive', 'Acesso inativo'],
  ] as const)('shows the %s login status in words', async (loginStatus, text) => {
    mockGuardians([guardian({ loginStatus })]);
    const user = userEvent.setup();
    renderRoutes(PATH);
    const list = await openGuardians(user);
    expect(within(card(list, 'Joana Souza')).getByText(text)).toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    mockGuardians([]);
    const user = userEvent.setup();
    renderRoutes(PATH);
    await user.click(await screen.findByRole('tab', { name: 'Responsáveis' }));
    expect(await screen.findByText('Nenhum responsável vinculado.')).toBeVisible();
  });

  it('shows an error with a retry when the list cannot load', async () => {
    const user = userEvent.setup();
    server.use(
      http.get(`*${BASE}`, () => HttpResponse.json(errorBody('internal', 'x'), { status: 500 })),
    );
    renderRoutes(PATH);
    await user.click(await screen.findByRole('tab', { name: 'Responsáveis' }));

    const panel = screen.getByRole('tabpanel', { name: 'Responsáveis' });
    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os responsáveis.',
    );
    mockGuardians([guardian()]);
    await user.click(within(panel).getByRole('button', { name: 'Tentar novamente' }));
    expect(await within(panel).findByText('Joana Souza')).toBeVisible();
  });

  it.each([
    ['a guardian', guardianUser],
    ['the athlete', selfUser],
  ])('is read-only for %s: no add, edit, remove or invite', async (_who, actor) => {
    mockSession(actor);
    const user = userEvent.setup();
    renderRoutes(PATH);
    const list = await openGuardians(user);

    expect(within(list).getByText('Carlos Souza')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Adicionar responsável' })).not.toBeInTheDocument();
    expect(within(list).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar contato' })).not.toBeInTheDocument();
    expect(within(list).queryByRole('combobox')).not.toBeInTheDocument();
  });
});

describe('Responsáveis tab: adding', () => {
  async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: 'Adicionar responsável' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar responsável' });
    await user.type(within(dialog).getByLabelText('CPF'), '39053344705');
    await user.type(within(dialog).getByLabelText('Nome completo'), 'Ana Lima');
    await pick(user, within(dialog).getByLabelText('Parentesco'), 'Avô ou avó');
    await user.type(within(dialog).getByLabelText('Telefone'), '64977776666');
    await user.type(within(dialog).getByLabelText('E-mail'), 'ana@example.com');
    await user.click(within(dialog).getByLabelText('Responsável principal'));
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));
    return dialog;
  }

  it('sends CPF, name, relationship, phone, email and primary', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('post', `*${BASE}`, () =>
      HttpResponse.json(
        { match: 'new', guardian: guardian({ personId: 'p3', fullName: 'Ana Lima' }) },
        { status: 201 },
      ),
    );
    renderRoutes(PATH);
    await openGuardians(user);
    await fillAndSubmit(user);

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      cpf: '39053344705',
      fullName: 'Ana Lima',
      relationship: 'grandparent',
      phone: '64977776666',
      contactEmail: 'ana@example.com',
      isPrimary: true,
    });
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Adicionar responsável' }),
      ).not.toBeInTheDocument(),
    );
    expect(await inToasts().findByText('Responsável adicionado.')).toBeVisible();
  });

  it('says when an existing person was linked with the data already on file', async () => {
    const user = userEvent.setup();
    mockWrite('post', `*${BASE}`, () =>
      HttpResponse.json({ match: 'existing', guardian: guardian() }, { status: 201 }),
    );
    renderRoutes(PATH);
    await openGuardians(user);
    await fillAndSubmit(user);

    expect(
      await inToasts().findByText(
        'Esta pessoa já estava cadastrada: o vínculo foi criado com os dados que já existiam.',
      ),
    ).toBeVisible();
  });

  it('refuses an invalid CPF and missing fields before sending', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('post', `*${BASE}`);
    renderRoutes(PATH);
    await openGuardians(user);

    await user.click(await screen.findByRole('button', { name: 'Adicionar responsável' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar responsável' });
    await user.type(within(dialog).getByLabelText('CPF'), '11111111111');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));

    expect(await within(dialog).findByText('CPF inválido.')).toBeVisible();
    expect(within(dialog).getByText('Informe o nome.')).toBeVisible();
    expect(within(dialog).getByText('Escolha o parentesco.')).toBeVisible();
    expect(bodies).toHaveLength(0);
  });

  it.each([
    [400, 'self_guardian', 'O atleta não pode ser responsável por si mesmo.'],
    [409, 'already_linked', 'Esta pessoa já é responsável por este atleta.'],
    [409, 'link_conflict', 'Outro pedido mudou os vínculos. Tente de novo.'],
  ])('shows %s %s in pt-BR inside the dialog', async (status, code, message) => {
    const user = userEvent.setup();
    mockWrite('post', `*${BASE}`, () => HttpResponse.json(errorBody(code, message), { status }));
    renderRoutes(PATH);
    await openGuardians(user);
    const dialog = await fillAndSubmit(user);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
  });
});

describe('Responsáveis tab: editing', () => {
  it('makes a guardian the primary one', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('patch', `*${BASE}/:personId`, () =>
      HttpResponse.json({ ...father, isPrimary: true }),
    );
    renderRoutes(PATH);
    const list = await openGuardians(user);

    await user.click(
      within(card(list, 'Carlos Souza')).getByRole('button', { name: 'Tornar principal' }),
    );

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ isPrimary: true });
    expect(await inToasts().findByText('Responsável principal atualizado.')).toBeVisible();
  });

  it('changes the relationship', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('patch', `*${BASE}/:personId`, () =>
      HttpResponse.json({ ...father, relationship: 'legal_guardian' }),
    );
    renderRoutes(PATH);
    const list = await openGuardians(user);

    await pick(
      user,
      within(card(list, 'Carlos Souza')).getByLabelText('Parentesco de Carlos Souza'),
      'Responsável legal',
    );

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ relationship: 'legal_guardian' });
  });

  it('shows the API message when an edit is refused', async () => {
    const user = userEvent.setup();
    mockWrite('patch', `*${BASE}/:personId`, () =>
      HttpResponse.json(errorBody('forbidden', 'Você não tem permissão para esta ação.'), {
        status: 403,
      }),
    );
    renderRoutes(PATH);
    const list = await openGuardians(user);
    await user.click(
      within(card(list, 'Carlos Souza')).getByRole('button', { name: 'Tornar principal' }),
    );

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Você não tem permissão para esta ação.',
    );
  });
});

describe('Responsáveis tab: editing the contact', () => {
  async function openDialog(user: ReturnType<typeof userEvent.setup>, name = 'Carlos Souza') {
    const list = await openGuardians(user);
    await user.click(within(card(list, name)).getByRole('button', { name: 'Editar contato' }));
    return screen.findByRole('dialog', { name: 'Editar contato' });
  }

  it('is offered to management on every card', async () => {
    const user = userEvent.setup();
    renderRoutes(PATH);
    const list = await openGuardians(user);
    expect(within(list).getAllByRole('button', { name: 'Editar contato' })).toHaveLength(2);
  });

  it('opens filled with the stored email and phone, and explains the invite', async () => {
    const user = userEvent.setup();
    renderRoutes(PATH);
    const dialog = await openDialog(user, 'Joana Souza');

    expect(within(dialog).getByLabelText('E-mail')).toHaveValue('joana@example.com');
    expect(within(dialog).getByLabelText('Telefone')).toHaveValue('(64) 98888-7777');
    expect(dialog).toHaveTextContent('O convite para entrar no sistema vai para este e-mail.');
    expect(dialog).toHaveTextContent('Não muda o e-mail de login de quem já tem acesso.');
  });

  it('sends only the changed email, lower-cased, and refreshes the list', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('patch', `*${BASE}/:personId`, () => {
      mockGuardians([guardian(), { ...father, contactEmail: 'novo@example.com' }]);
      return HttpResponse.json({ ...father, contactEmail: 'novo@example.com' });
    });
    renderRoutes(PATH);
    const dialog = await openDialog(user);

    const email = within(dialog).getByLabelText('E-mail');
    await user.clear(email);
    await user.type(email, '  Novo@Example.com ');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ contactEmail: 'novo@example.com' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await inToasts().findByText('Contato atualizado.')).toBeVisible();
    expect(await screen.findByText('novo@example.com')).toBeVisible();
  });

  it('sends only the changed phone, as digits', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('patch', `*${BASE}/:personId`, () => HttpResponse.json(father));
    renderRoutes(PATH);
    const dialog = await openDialog(user);

    await user.type(within(dialog).getByLabelText('Telefone'), '64977776666');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ phone: '64977776666' });
  });

  it('clears the email with null', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('patch', `*${BASE}/:personId`, () => HttpResponse.json(father));
    renderRoutes(PATH);
    const dialog = await openDialog(user);

    await user.clear(within(dialog).getByLabelText('E-mail'));
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ contactEmail: null });
  });

  it('sends nothing when nothing changed', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('patch', `*${BASE}/:personId`);
    renderRoutes(PATH);
    const dialog = await openDialog(user);

    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await within(dialog).findByText('Nenhuma alteração para salvar.')).toBeVisible();
    expect(bodies).toHaveLength(0);
  });

  it('blocks an invalid email before sending', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('patch', `*${BASE}/:personId`);
    renderRoutes(PATH);
    const dialog = await openDialog(user);

    const email = within(dialog).getByLabelText('E-mail');
    await user.clear(email);
    await user.type(email, 'sem-arroba');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await within(dialog).findByText('Informe um e-mail válido.')).toBeVisible();
    expect(bodies).toHaveLength(0);
  });

  it.each([
    ['an incomplete', '6499'],
    ['an emptied', ''],
  ])('blocks %s phone, since the phone cannot be cleared', async (_what, typed) => {
    const user = userEvent.setup();
    mockGuardians([guardian(), father]);
    const bodies = mockWrite('patch', `*${BASE}/:personId`);
    renderRoutes(PATH);
    const dialog = await openDialog(user, 'Joana Souza');

    const phone = within(dialog).getByLabelText('Telefone');
    await user.clear(phone);
    if (typed) await user.type(phone, typed);
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await within(dialog).findByText('Informe um telefone com DDD.')).toBeVisible();
    expect(bodies).toHaveLength(0);
  });

  it.each([
    [400, 'validation_failed', 'Dados inválidos. Confira os campos e tente de novo.'],
    [403, 'forbidden', 'Você não tem permissão para esta ação.'],
    [409, 'email_conflict', 'Este e-mail já é usado por outra pessoa.'],
  ])('shows %s %s in pt-BR inside the dialog', async (status, code, message) => {
    const user = userEvent.setup();
    mockWrite('patch', `*${BASE}/:personId`, () =>
      HttpResponse.json(errorBody(code, message), { status }),
    );
    renderRoutes(PATH);
    const dialog = await openDialog(user);

    const email = within(dialog).getByLabelText('E-mail');
    await user.clear(email);
    await user.type(email, 'outro@example.com');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
  });

  it('cancelling sends nothing', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('patch', `*${BASE}/:personId`);
    renderRoutes(PATH);
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(bodies).toHaveLength(0);
  });
});

describe('Responsáveis tab: removing', () => {
  it('asks for confirmation, and cancelling sends nothing', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    server.use(
      http.delete(`*${BASE}/:personId`, () => {
        calls.push('delete');
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoutes(PATH);
    const list = await openGuardians(user);

    await user.click(within(card(list, 'Carlos Souza')).getByRole('button', { name: 'Remover' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remover responsável?' });
    expect(dialog).toHaveTextContent('Carlos Souza');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('removes the link once confirmed and refreshes the list', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    server.use(
      http.delete(`*${BASE}/:personId`, ({ params }) => {
        calls.push(String(params.personId));
        mockGuardians([guardian()]);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoutes(PATH);
    const list = await openGuardians(user);

    await user.click(within(card(list, 'Carlos Souza')).getByRole('button', { name: 'Remover' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remover responsável?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remover responsável' }));

    await waitFor(() => expect(calls).toEqual([GUARDIAN_PERSON.father]));
    await waitFor(() => expect(screen.queryByText('Carlos Souza')).not.toBeInTheDocument());
    expect(await inToasts().findByText('Responsável removido.')).toBeVisible();
  });

  it('shows last_guardian in pt-BR and keeps the guardian', async () => {
    const user = userEvent.setup();
    const message = 'Um atleta menor de idade precisa de pelo menos um responsável.';
    server.use(
      http.delete(`*${BASE}/:personId`, () =>
        HttpResponse.json(errorBody('last_guardian', message), { status: 409 }),
      ),
    );
    renderRoutes(PATH);
    const list = await openGuardians(user);

    await user.click(within(card(list, 'Carlos Souza')).getByRole('button', { name: 'Remover' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remover responsável?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remover responsável' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByText('Carlos Souza')).toBeInTheDocument();
  });
});

describe('Responsáveis tab: invite', () => {
  it('offers "Enviar convite" to a guardian with no access and "Reenviar convite" to an invited one', async () => {
    mockGuardians([guardian({ loginStatus: 'invited' }), father]);
    const user = userEvent.setup();
    renderRoutes(PATH);
    const list = await openGuardians(user);

    expect(
      within(card(list, 'Carlos Souza')).getByRole('button', { name: 'Enviar convite' }),
    ).toBeInTheDocument();
    expect(
      within(card(list, 'Joana Souza')).getByRole('button', { name: 'Reenviar convite' }),
    ).toBeInTheDocument();
  });

  it('does not offer an invite to someone who already has access', async () => {
    const user = userEvent.setup();
    renderRoutes(PATH);
    const list = await openGuardians(user);
    expect(
      within(card(list, 'Joana Souza')).queryByRole('button', { name: /convite/ }),
    ).not.toBeInTheDocument();
  });

  it('sends the invite and says where it went', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    server.use(
      http.post(`*${BASE}/:personId/invite`, ({ params }) => {
        calls.push(String(params.personId));
        return HttpResponse.json({
          loginStatus: 'invited',
          email: 'carlos@example.com',
          resent: false,
        });
      }),
    );
    renderRoutes(PATH);
    const list = await openGuardians(user);

    await user.click(
      within(card(list, 'Carlos Souza')).getByRole('button', { name: 'Enviar convite' }),
    );

    expect(await inToasts().findByText('Convite enviado para carlos@example.com.')).toBeVisible();
    expect(calls).toEqual([GUARDIAN_PERSON.father]);
  });

  it('says "reenviado" when the invite was resent', async () => {
    mockGuardians([guardian({ loginStatus: 'invited' })]);
    const user = userEvent.setup();
    server.use(
      http.post(`*${BASE}/:personId/invite`, () =>
        HttpResponse.json({ loginStatus: 'invited', email: 'joana@example.com', resent: true }),
      ),
    );
    renderRoutes(PATH);
    const list = await openGuardians(user);
    await user.click(
      within(card(list, 'Joana Souza')).getByRole('button', { name: 'Reenviar convite' }),
    );

    expect(await inToasts().findByText('Convite reenviado para joana@example.com.')).toBeVisible();
  });

  it.each([
    ['has_login', 'Esta pessoa já tem acesso ao sistema.'],
    ['no_contact_email', 'Esta pessoa não tem e-mail de contato cadastrado.'],
    ['email_conflict', 'Outra pessoa já usa este e-mail para entrar.'],
  ])('shows %s in pt-BR', async (code, message) => {
    const user = userEvent.setup();
    server.use(
      http.post(`*${BASE}/:personId/invite`, () =>
        HttpResponse.json(errorBody(code, message), { status: 409 }),
      ),
    );
    renderRoutes(PATH);
    const list = await openGuardians(user);
    await user.click(
      within(card(list, 'Carlos Souza')).getByRole('button', { name: 'Enviar convite' }),
    );

    expect(await inToasts().findByRole('alert')).toHaveTextContent(message);
  });
});
