import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installUnauthorizedHandler } from '@/features/auth/unauthorized-handler';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';

/** 22/12/2026, 09:00 in Brasília. Only `Date` is faked: MSW and user-event keep real timers. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-22T12:00:00.000Z'));
});

let uninstall: (() => void) | undefined;
afterEach(() => {
  vi.useRealTimers();
  uninstall?.();
  uninstall = undefined;
});

const IN_14_DAYS = '2027-01-05T15:00:00.000Z';
const IN_16_DAYS = '2027-01-07T15:00:00.000Z';
const NEXT_YEAR = '2027-12-22T15:00:00.000Z';

const userExpiringAt = (passwordExpiresAt?: string | null) => ({
  ...coachUser,
  derivedRoles: [],
  actingFor: [],
  coachId: null,
  coachedAthleteCount: 0,
  passwordExpired: false,
  ...(passwordExpiresAt !== undefined && { passwordExpiresAt }),
});

function mockAccount(passwordExpiresAt: string | null | undefined = NEXT_YEAR) {
  mockSession(userExpiringAt(passwordExpiresAt));
  server.use(http.get('*/api/auth/sessions', () => HttpResponse.json({ sessions: [] })));
}

/** Answers the change with `status`/`body` and records what was sent. */
function mockChange(status = 200, body: object = { passwordExpiresAt: NEXT_YEAR }) {
  const sent: unknown[] = [];
  server.use(
    http.post('*/api/auth/password/change', async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json(body, { status });
    }),
  );
  return sent;
}

async function section() {
  return within(await screen.findByRole('region', { name: 'Alterar senha' }));
}

async function fill(current: string, next: string, confirmation = next) {
  const form = await section();
  if (current) await userEvent.type(form.getByLabelText('Senha atual'), current);
  if (next) await userEvent.type(form.getByLabelText('Nova senha'), next);
  if (confirmation) {
    await userEvent.type(form.getByLabelText('Confirmar nova senha'), confirmation);
  }
  await userEvent.click(form.getByRole('button', { name: 'Salvar nova senha' }));
  return form;
}

describe('/minha-conta: change password', () => {
  it('has the three fields, the requirements and the show buttons', async () => {
    mockAccount();
    renderRoutes('/minha-conta');
    const form = await section();
    expect(form.getByLabelText('Senha atual')).toHaveAttribute('autocomplete', 'current-password');
    expect(form.getByLabelText('Nova senha')).toHaveAttribute('autocomplete', 'new-password');
    expect(form.getByLabelText('Confirmar nova senha')).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
    for (const label of ['Senha atual', 'Nova senha', 'Confirmar nova senha']) {
      expect(form.getByLabelText(label)).toHaveAttribute('type', 'password');
    }
    expect(form.getByRole('list', { name: 'Requisitos da senha' })).toBeVisible();
    expect(form.getAllByRole('button', { name: 'Mostrar senha' })).toHaveLength(3);
  });

  it('sends both passwords, toasts, says other sessions ended and clears the fields', async () => {
    mockAccount(IN_14_DAYS);
    const sent = mockChange();
    const { queryClient } = renderRoutes('/minha-conta');
    await (await section()).findByText('Sua senha vale até 05/01/2027.');
    mockSession(userExpiringAt(NEXT_YEAR));
    const form = await fill('Antiga#123', 'Segredo#123');

    expect(await inToasts().findByRole('status')).toHaveTextContent('Senha alterada.');
    expect(form.getByText('Os outros dispositivos foram desconectados.')).toBeVisible();
    expect(sent).toEqual([{ currentPassword: 'Antiga#123', newPassword: 'Segredo#123' }]);
    for (const label of ['Senha atual', 'Nova senha', 'Confirmar nova senha']) {
      expect(form.getByLabelText(label)).toHaveValue('');
    }
    expect(await form.findByText('Sua senha vale até 22/12/2027.')).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Aviso de senha' })).toBeNull(),
    );
    // Nothing keeps the passwords once the form is cleared.
    const cached = JSON.stringify([
      queryClient
        .getMutationCache()
        .getAll()
        .map((mutation) => mutation.state.variables),
      queryClient
        .getQueryCache()
        .getAll()
        .map((query) => [query.queryKey, query.state.data]),
    ]);
    expect(cached).not.toContain('Segredo#123');
    expect(cached).not.toContain('Antiga#123');
  });

  it('shows a wrong current password under that field and keeps the session', async () => {
    mockAccount();
    mockChange(401, errorBody('invalid_credentials', 'E-mail ou senha incorretos.'));
    const { router } = renderRoutes('/minha-conta');
    uninstall = installUnauthorizedHandler({ router });
    const form = await fill('Errada#123', 'Segredo#123');

    expect(await form.findByText('Senha atual incorreta.')).toBeVisible();
    const current = form.getByLabelText('Senha atual');
    expect(current).toBeInvalid();
    expect(current).toHaveAccessibleDescription('Senha atual incorreta.');
    expect(screen.queryByText('E-mail ou senha incorretos.')).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/minha-conta');
    expect(form.getByLabelText('Nova senha')).toHaveValue('Segredo#123');

    await userEvent.type(current, 'x');
    expect(form.queryByText('Senha atual incorreta.')).not.toBeInTheDocument();
  });

  it('shows a reused password under the new password field', async () => {
    mockAccount();
    mockChange(422, errorBody('password_reused', 'A nova senha não pode ser igual.'));
    renderRoutes('/minha-conta');
    const form = await fill('Antiga#123', 'Segredo#123');

    expect(await form.findByText('Use uma senha diferente das últimas cinco.')).toBeVisible();
    const next = form.getByLabelText('Nova senha');
    expect(next).toBeInvalid();
    expect(next).toHaveAccessibleDescription(/Use uma senha diferente das últimas cinco\./);
  });

  it("shows the API's weak password message under the new password field", async () => {
    mockAccount();
    mockChange(400, errorBody('weak_password', 'A senha não pode ser igual ao seu e-mail.'));
    renderRoutes('/minha-conta');
    const form = await fill('Antiga#123', 'Segredo#123');
    expect(await form.findByText('A senha não pode ser igual ao seu e-mail.')).toBeVisible();
    expect(form.getByLabelText('Nova senha')).toBeInvalid();
  });

  it('asks for each empty field without calling the API', async () => {
    mockAccount();
    const sent = mockChange();
    renderRoutes('/minha-conta');
    const form = await fill('', '', '');
    expect(form.getByLabelText('Senha atual')).toHaveAccessibleDescription(
      'Informe a sua senha atual.',
    );
    expect(form.getByLabelText('Nova senha')).toHaveAccessibleDescription(/Informe a nova senha\./);
    expect(form.getByLabelText('Confirmar nova senha')).toHaveAccessibleDescription(
      'Confirme a nova senha.',
    );
    expect(form.getByLabelText('Senha atual')).toHaveFocus();
    expect(sent).toEqual([]);
  });

  it('checks the rules and the confirmation before calling the API', async () => {
    mockAccount();
    const sent = mockChange();
    renderRoutes('/minha-conta');
    const form = await fill('Antiga#123', 'segredo#123');
    expect(await form.findByText('A senha precisa ter uma letra maiúscula.')).toBeVisible();
    await userEvent.clear(form.getByLabelText('Nova senha'));
    await userEvent.clear(form.getByLabelText('Confirmar nova senha'));
    await userEvent.type(form.getByLabelText('Nova senha'), 'Segredo#123');
    await userEvent.type(form.getByLabelText('Confirmar nova senha'), 'Outra#1234');
    await userEvent.click(form.getByRole('button', { name: 'Salvar nova senha' }));
    expect(form.getByText('As senhas não são iguais.')).toBeVisible();
    expect(sent).toEqual([]);
  });

  it.each([
    [429, errorBody('rate_limited', 'Muitas tentativas. Tente mais tarde.'), 'Muitas tentativas.'],
    [500, errorBody('internal_error', 'boom'), 'Não foi possível alterar a senha agora.'],
  ])('toasts a %i and keeps what was typed', async (status, body, message) => {
    mockAccount();
    mockChange(status, body);
    renderRoutes('/minha-conta');
    const form = await fill('Antiga#123', 'Segredo#123');
    expect(await inToasts().findByRole('alert')).toHaveTextContent(message);
    expect(form.getByLabelText('Nova senha')).toHaveValue('Segredo#123');
    expect(form.getByRole('button', { name: 'Salvar nova senha' })).toBeEnabled();
  });

  it('goes to the login when the session ended meanwhile', async () => {
    mockAccount();
    mockChange(401, errorBody('unauthorized', 'Entre para continuar.'));
    const { router } = renderRoutes('/minha-conta');
    await section();
    server.use(
      http.get('*/api/auth/me', () =>
        HttpResponse.json(errorBody('unauthorized', 'Entre para continuar.'), { status: 401 }),
      ),
    );
    await fill('Antiga#123', 'Segredo#123');
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
  });
});

describe('/minha-conta: password expiry', () => {
  it('says until when the password is valid, without a notice far from the date', async () => {
    mockAccount(IN_16_DAYS);
    renderRoutes('/minha-conta');
    const form = await section();
    expect(form.getByText('Sua senha vale até 07/01/2027.')).toBeVisible();
    expect(form.queryByText(/Sua senha vence/)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Aviso de senha' })).not.toBeInTheDocument();
  });

  it('gives a notice in the section and a banner under the header with 14 days left', async () => {
    mockAccount(IN_14_DAYS);
    renderRoutes('/minha-conta');
    const form = await section();
    expect(form.getByText('Sua senha vence em 14 dias.')).toBeVisible();
    const banner = within(screen.getByRole('region', { name: 'Aviso de senha' }));
    expect(banner.getByText('Sua senha vence em 14 dias.')).toBeVisible();
    expect(banner.getByRole('link', { name: 'Alterar senha' })).toBeVisible();

    await userEvent.click(form.getByRole('button', { name: 'Alterar senha' }));
    expect(form.getByLabelText('Senha atual')).toHaveFocus();
  });

  it.each([[null], [undefined]])('says nothing when the date is %s', async (value) => {
    mockSession(userExpiringAt(value));
    server.use(http.get('*/api/auth/sessions', () => HttpResponse.json({ sessions: [] })));
    renderRoutes('/minha-conta');
    const form = await section();
    expect(form.queryByText(/Sua senha vale até/)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Aviso de senha' })).not.toBeInTheDocument();
  });

  it('takes the banner button on another screen to the focused form', async () => {
    mockAccount(IN_14_DAYS);
    const { router } = renderRoutes('/');
    const banner = within(await screen.findByRole('region', { name: 'Aviso de senha' }));
    await userEvent.click(banner.getByRole('link', { name: 'Alterar senha' }));
    expect(router.state.location.pathname).toBe('/minha-conta');
    await waitFor(async () =>
      expect((await section()).getByLabelText('Senha atual')).toHaveFocus(),
    );
  });
});
