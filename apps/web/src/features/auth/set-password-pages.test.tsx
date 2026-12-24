import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { derivedUser, pedro } from '@/features/my-area/test-fixtures';
import { adminUser, errorBody, mockSession, mockSessionStartedByLogin } from '@/test/api-mocks';
import { anyGreeting } from '@/test/greeting';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';

const REQUIREMENTS = [
  'De 8 a 128 caracteres',
  'Uma letra maiúscula',
  'Uma letra minúscula',
  'Um número',
  'Um caractere especial (como ! @ # ?)',
] as const;

/** The checklist row for one requirement. */
function requirement(label: string) {
  const row = screen.getByText(label).closest('li');
  if (!row) throw new Error(`no checklist row for ${label}`);
  return row;
}

function expectState(label: string, state: 'atendido' | 'pendente') {
  const other = state === 'atendido' ? 'pendente' : 'atendido';
  expect(requirement(label)).toHaveTextContent(state);
  expect(requirement(label)).not.toHaveTextContent(other);
}

/** The memory router keeps its own location, so the real URL is set to what the email link opens. */
function openLink(path: string) {
  window.history.replaceState(null, '', path);
  return renderRoutes(path);
}

async function fill(password: string, confirmation = password) {
  await userEvent.type(screen.getByLabelText('Nova senha'), password);
  await userEvent.type(screen.getByLabelText('Confirmar nova senha'), confirmation);
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
});

const pages = [
  {
    name: 'InvitePage',
    path: '/convite',
    api: '*/api/auth/invite/accept',
    heading: 'Criar senha',
    button: 'Criar senha e entrar',
  },
  {
    name: 'ResetPasswordPage',
    path: '/redefinir-senha',
    api: '*/api/auth/password/reset',
    heading: 'Redefinir senha',
    button: 'Redefinir senha',
  },
] as const;

describe.each(pages)('$name', ({ path, api, heading, button }) => {
  it('renders two labelled password fields and the requirements checklist', () => {
    openLink(`${path}#token=tok123`);
    expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    expect(screen.getByLabelText('Nova senha')).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText('Nova senha')).toHaveAttribute('autocomplete', 'new-password');
    expect(screen.getByLabelText('Confirmar nova senha')).toHaveAttribute('type', 'password');
    const list = screen.getByRole('list', { name: 'Requisitos da senha' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(REQUIREMENTS.length);
    expect(screen.getByLabelText('Nova senha')).toHaveAccessibleDescription(
      /De 8 a 128 caracteres/,
    );
  });

  it('shows and hides each password field on its own, and sends what was typed', async () => {
    let body: unknown;
    server.use(
      http.post(api, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 });
      }),
    );
    openLink(`${path}#token=tok123`);
    await fill('Segredo#123');
    const [first, second] = screen.getAllByRole('button', { name: 'Mostrar senha' });
    if (!first || !second) throw new Error('expected one show button per password field');
    await userEvent.click(first);
    expect(screen.getByLabelText('Nova senha')).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('Confirmar nova senha')).toHaveAttribute('type', 'password');
    expect(first).toHaveAttribute('aria-pressed', 'true');
    expect(first).toHaveAccessibleName('Ocultar senha');
    await userEvent.click(second);
    expect(screen.getByLabelText('Confirmar nova senha')).toHaveAttribute('type', 'text');
    expect(body).toBeUndefined();
    await userEvent.click(screen.getByRole('button', { name: button }));
    await inToasts().findByRole('alert');
    expect(body).toEqual({ token: 'tok123', password: 'Segredo#123' });
  });

  it('shows the throttling message (429) as a toast, not inside the form', async () => {
    server.use(
      http.post(api, () =>
        HttpResponse.json(errorBody('rate_limited', 'Muitas tentativas. Tente mais tarde.'), {
          status: 429,
        }),
      ),
    );
    openLink(`${path}#token=tok123`);
    await fill('Segredo#123');
    await userEvent.click(screen.getByRole('button', { name: button }));
    expect(await inToasts().findByRole('alert')).toHaveTextContent('Muitas tentativas.');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('button', { name: button })).toBeEnabled();
  });

  it('starts with every requirement pending', () => {
    openLink(`${path}#token=tok123`);
    for (const label of REQUIREMENTS) expectState(label, 'pendente');
  });

  it('flips each requirement to met as the person types', async () => {
    openLink(`${path}#token=tok123`);
    const field = screen.getByLabelText('Nova senha');
    await userEvent.type(field, 'abcdefgh');
    expectState('De 8 a 128 caracteres', 'atendido');
    expectState('Uma letra minúscula', 'atendido');
    expectState('Uma letra maiúscula', 'pendente');
    expectState('Um número', 'pendente');
    expectState('Um caractere especial (como ! @ # ?)', 'pendente');
    await userEvent.type(field, 'A');
    expectState('Uma letra maiúscula', 'atendido');
    await userEvent.type(field, '1');
    expectState('Um número', 'atendido');
    await userEvent.type(field, '#');
    expectState('Um caractere especial (como ! @ # ?)', 'atendido');
    await userEvent.clear(field);
    for (const label of REQUIREMENTS) expectState(label, 'pendente');
  });

  it('counts an accented uppercase letter as uppercase', async () => {
    openLink(`${path}#token=tok123`);
    await userEvent.type(screen.getByLabelText('Nova senha'), 'É');
    expectState('Uma letra maiúscula', 'atendido');
    expectState('Uma letra minúscula', 'pendente');
  });

  it('marks the length unmet again past 128 characters', async () => {
    openLink(`${path}#token=tok123`);
    await userEvent.click(screen.getByLabelText('Nova senha'));
    await userEvent.paste('a'.repeat(128));
    expectState('De 8 a 128 caracteres', 'atendido');
    await userEvent.paste('a');
    expectState('De 8 a 128 caracteres', 'pendente');
  });

  it('announces the checklist to screen readers', () => {
    openLink(`${path}#token=tok123`);
    const list = screen.getByRole('list', { name: 'Requisitos da senha' });
    expect(list).toHaveAttribute('aria-live', 'polite');
    expect(requirement('Um número')).toHaveTextContent('Um número, pendente');
  });

  it('does not call the API and names the first missing requirement when one is unmet', async () => {
    let called = false;
    server.use(
      http.post(api, () => {
        called = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    openLink(`${path}#token=tok123`);
    await fill('segredo#123');
    const submit = screen.getByRole('button', { name: button });
    expect(submit).toBeEnabled();
    await userEvent.click(submit);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A senha precisa ter uma letra maiúscula.',
    );
    expect(called).toBe(false);
    expect(submit).toBeEnabled();
  });

  it('clears the missing-requirement message once the password is fixed', async () => {
    openLink(`${path}#token=tok123`);
    await fill('segredo#123');
    await userEvent.click(screen.getByRole('button', { name: button }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Nova senha'), 'X');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('reads the token from the URL fragment and removes it from the address bar', async () => {
    openLink(`${path}#token=tok123`);
    await screen.findByLabelText('Nova senha');
    expect(window.location.hash).toBe('');
    expect(window.location.href).not.toContain('tok123');
  });

  it('posts the token and the password', async () => {
    let body: unknown;
    mockSession(adminUser);
    server.use(
      http.post(api, async ({ request }) => {
        body = await request.json();
        return path === '/convite'
          ? HttpResponse.json(adminUser)
          : new HttpResponse(null, { status: 204 });
      }),
      http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
    );
    openLink(`${path}#token=tok123`);
    await fill('Segredo#123');
    await userEvent.click(screen.getByRole('button', { name: button }));
    await screen.findByRole('heading', { level: 1 });
    expect(body).toEqual({ token: 'tok123', password: 'Segredo#123' });
  });

  it('blocks the request when the confirmation does not match', async () => {
    let called = false;
    server.use(
      http.post(api, () => {
        called = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    openLink(`${path}#token=tok123`);
    await fill('Segredo#123', 'Outra#1234');
    await userEvent.click(screen.getByRole('button', { name: button }));
    const confirmation = screen.getByLabelText('Confirmar nova senha');
    expect(await screen.findByText('As senhas não são iguais.')).toBeInTheDocument();
    expect(confirmation).toHaveAccessibleDescription(/As senhas não são iguais\./);
    expect(confirmation).toBeInvalid();
    expect(called).toBe(false);
  });

  it.each(['weak_password', 'validation_failed'])(
    'shows the API message as is on a 400 %s and keeps the form',
    async (code) => {
      server.use(
        http.post(api, () =>
          HttpResponse.json(errorBody(code, 'A senha precisa ter um caractere especial.'), {
            status: 400,
          }),
        ),
      );
      openLink(`${path}#token=tok123`);
      await fill('Segredo#123');
      await userEvent.click(screen.getByRole('button', { name: button }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'A senha precisa ter um caractere especial.',
      );
      expect(screen.getByLabelText('Nova senha')).toBeEnabled();
    },
  );

  it('shows a reused password under the new password field', async () => {
    server.use(
      http.post(api, () =>
        HttpResponse.json(errorBody('password_reused', 'A nova senha não pode ser igual.'), {
          status: 422,
        }),
      ),
    );
    openLink(`${path}#token=tok123`);
    await fill('Segredo#123');
    await userEvent.click(screen.getByRole('button', { name: button }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Use uma senha diferente das últimas cinco.',
    );
    const field = screen.getByLabelText('Nova senha');
    expect(field).toBeInvalid();
    expect(field).toHaveAccessibleDescription(/Use uma senha diferente das últimas cinco\./);
    expect(screen.getByRole('button', { name: button })).toBeEnabled();
  });

  it('shows our message under each empty field, not the browser bubble', async () => {
    let called = false;
    server.use(
      http.post(api, () => {
        called = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    openLink(`${path}#token=tok123`);
    const password = screen.getByLabelText('Nova senha');
    const confirmation = screen.getByLabelText('Confirmar nova senha');
    // The browser's own validation, and its bubble, is off.
    expect(password.closest('form')).toHaveAttribute('novalidate');
    await userEvent.click(screen.getByRole('button', { name: button }));
    expect(password).toBeInvalid();
    expect(password).toHaveAccessibleDescription(/Informe a nova senha\./);
    expect(confirmation).toBeInvalid();
    expect(confirmation).toHaveAccessibleDescription('Confirme a nova senha.');
    expect(password).toHaveFocus();
    expect(called).toBe(false);
  });

  it('asks only for the empty confirmation, and drops the message on typing', async () => {
    openLink(`${path}#token=tok123`);
    await userEvent.type(screen.getByLabelText('Nova senha'), 'Segredo#123');
    await userEvent.click(screen.getByRole('button', { name: button }));
    const confirmation = screen.getByLabelText('Confirmar nova senha');
    expect(screen.getByRole('alert')).toHaveTextContent('Confirme a nova senha.');
    expect(confirmation).toHaveFocus();
    await userEvent.type(confirmation, 'S');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('offers a new link when the token is invalid or expired', async () => {
    server.use(
      http.post(api, () =>
        HttpResponse.json(errorBody('invalid_token', 'Este link expirou ou já foi usado.'), {
          status: 400,
        }),
      ),
    );
    openLink(`${path}#token=old`);
    await fill('Segredo#123');
    await userEvent.click(screen.getByRole('button', { name: button }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Este link expirou ou já foi usado.',
    );
    expect(screen.getByRole('link', { name: 'Pedir um novo link' })).toHaveAttribute(
      'href',
      '/esqueci-a-senha',
    );
    expect(screen.queryByLabelText('Nova senha')).not.toBeInTheDocument();
  });

  it('shows the invalid-link state without calling the API when there is no token', () => {
    let called = false;
    server.use(
      http.post(api, () => {
        called = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    openLink(path);
    expect(screen.getByRole('alert')).toHaveTextContent('Este link não é válido.');
    expect(screen.getByRole('link', { name: 'Pedir um novo link' })).toBeInTheDocument();
    expect(called).toBe(false);
  });

  it('shows a friendly message on a server error', async () => {
    server.use(
      http.post(api, () => HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 })),
    );
    openLink(`${path}#token=tok123`);
    await fill('Segredo#123');
    await userEvent.click(screen.getByRole('button', { name: button }));
    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Não foi possível salvar a senha agora. Tente novamente.',
    );
  });
});

describe('after setting the password', () => {
  it('invite: refetches /auth/me so actingFor is there right away', async () => {
    const session = mockSessionStartedByLogin(derivedUser([pedro]));
    server.use(
      http.post('*/api/auth/invite/accept', () => {
        session.start();
        return HttpResponse.json(adminUser);
      }),
      http.get('*/api/athletes/:id', () =>
        HttpResponse.json({ error: { code: 'not_found', message: 'x' } }, { status: 404 }),
      ),
    );
    const { router } = openLink('/convite#token=tok123');
    await fill('Segredo#123');
    await userEvent.click(screen.getByRole('button', { name: 'Criar senha e entrar' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/minha-area/${pedro.athleteId}`),
    );
    // The router moves before the screen does: the switcher of the previous screen, with no area
    // chosen yet, may still be there. So the value is waited for, not only the element.
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Área' })).toHaveValue(pedro.athleteId),
    );
  });

  it('invite: logs the user in and lands on the home page', async () => {
    const session = mockSessionStartedByLogin(adminUser);
    server.use(
      http.post('*/api/auth/invite/accept', () => {
        session.start();
        return HttpResponse.json(adminUser);
      }),
      http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
    );
    const { router } = openLink('/convite#token=tok123');
    await fill('Segredo#123');
    await userEvent.click(screen.getByRole('button', { name: 'Criar senha e entrar' }));
    expect(await screen.findByRole('heading', { level: 1, name: anyGreeting })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
  });

  it('reset: goes to the login with a success notice', async () => {
    server.use(
      http.post('*/api/auth/password/reset', () => new HttpResponse(null, { status: 204 })),
    );
    const { router } = openLink('/redefinir-senha#token=tok123');
    await fill('Segredo#123');
    await userEvent.click(screen.getByRole('button', { name: 'Redefinir senha' }));
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/entrar');
    expect(await inToasts().findByRole('status')).toHaveTextContent(
      'Senha alterada. Entre com a nova senha.',
    );
    // Only the toast: no loose line inside the login form.
    expect(screen.getAllByRole('status', { hidden: false })).toHaveLength(1);
  });
});
