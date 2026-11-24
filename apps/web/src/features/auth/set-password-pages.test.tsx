import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { adminUser, errorBody } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';

const HINT =
  'Use no mínimo 8 caracteres, com letra maiúscula, letra minúscula, número e caractere especial.';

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
  it('renders two labelled password fields and the static password rule', () => {
    openLink(`${path}#token=tok123`);
    expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    expect(screen.getByLabelText('Nova senha')).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText('Nova senha')).toHaveAttribute('autocomplete', 'new-password');
    expect(screen.getByLabelText('Confirmar nova senha')).toHaveAttribute('type', 'password');
    expect(screen.getByText(HINT)).toBeInTheDocument();
  });

  it('reads the token from the URL fragment and removes it from the address bar', async () => {
    openLink(`${path}#token=tok123`);
    await screen.findByLabelText('Nova senha');
    expect(window.location.hash).toBe('');
    expect(window.location.href).not.toContain('tok123');
  });

  it('posts the token and the password', async () => {
    let body: unknown;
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
      await fill('Segredo123');
      await userEvent.click(screen.getByRole('button', { name: button }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'A senha precisa ter um caractere especial.',
      );
      expect(screen.getByLabelText('Nova senha')).toBeEnabled();
    },
  );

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
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível salvar a senha agora. Tente novamente.',
    );
  });
});

describe('after setting the password', () => {
  it('invite: logs the user in and lands on the home page', async () => {
    server.use(
      http.post('*/api/auth/invite/accept', () => HttpResponse.json(adminUser)),
      http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
    );
    const { router } = openLink('/convite#token=tok123');
    await fill('Segredo#123');
    await userEvent.click(screen.getByRole('button', { name: 'Criar senha e entrar' }));
    expect(await screen.findByRole('heading', { name: 'Início' })).toBeInTheDocument();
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
    expect(screen.getByRole('status')).toHaveTextContent('Senha alterada. Entre com a nova senha.');
  });
});
