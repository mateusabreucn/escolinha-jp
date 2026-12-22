import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { derivedUser, pedro } from '@/features/my-area/test-fixtures';
import { adminUser, errorBody, mockNoSession, mockSessionStartedByLogin } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';

async function fillAndSubmit(email = 'ana@example.com', password = 'Segredo#123') {
  await userEvent.type(await screen.findByLabelText('E-mail'), email);
  await userEvent.type(screen.getByLabelText('Senha'), password);
  await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
}

/** A successful login starts the session that `GET /auth/me` then reports. */
let session: ReturnType<typeof mockSessionStartedByLogin> | undefined;

function mockLogin(response: Response) {
  let body: unknown;
  server.use(
    http.post('*/api/auth/login', async ({ request }) => {
      body = await request.json();
      if (response.ok) session?.start();
      return response.clone();
    }),
  );
  return () => body;
}

const loginFailure = (status: number, code: string, message: string) =>
  Response.json(errorBody(code, message), { status });

describe('LoginPage', () => {
  beforeEach(() => {
    mockNoSession();
    session = mockSessionStartedByLogin(adminUser);
  });

  it('refetches /auth/me after login instead of copying the login response', async () => {
    // The login answers with the M3 shape (no actingFor); /auth/me has the full one.
    session = mockSessionStartedByLogin(derivedUser([pedro]));
    server.use(
      http.get('*/api/athletes/:id', () =>
        HttpResponse.json({ error: { code: 'not_found', message: 'x' } }, { status: 404 }),
      ),
    );
    mockLogin(Response.json(adminUser));
    const { router } = renderRoutes('/entrar');
    await fillAndSubmit();
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/minha-area/${pedro.athleteId}`),
    );
    // The select can appear before its value is set on a slow machine: wait for the value.
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Área' })).toHaveValue(pedro.athleteId),
    );
  });

  it('shows the original shield above the heading at its 1:1 ratio', async () => {
    renderRoutes('/entrar');
    const shield = await screen.findByRole('img', { name: 'Escolinha JP' });
    expect(shield).toHaveAttribute('src', '/brand/shield.svg');
    expect(shield).toHaveAttribute('width', '96');
    expect(shield).toHaveAttribute('height', '96');
    const heading = screen.getByRole('heading', { name: 'Entrar' });
    expect(shield.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders an enabled, labelled form with a link to "Esqueci minha senha"', async () => {
    renderRoutes('/entrar');
    expect(await screen.findByLabelText('E-mail')).toBeEnabled();
    expect(screen.getByLabelText('Senha')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled();
    expect(screen.getByRole('link', { name: 'Esqueci minha senha' })).toHaveAttribute(
      'href',
      '/esqueci-a-senha',
    );
  });

  it('posts the credentials and lands on the home page', async () => {
    const sent = mockLogin(Response.json(adminUser));
    server.use(
      http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
    );
    const { router } = renderRoutes('/entrar');
    await fillAndSubmit();
    expect(await screen.findByRole('heading', { level: 1, name: /^Olá/ })).toBeInTheDocument();
    expect(sent()).toEqual({ email: 'ana@example.com', password: 'Segredo#123' });
    expect(router.state.location.pathname).toBe('/');
  });

  it('goes back to the page that was requested before login', async () => {
    mockLogin(Response.json(adminUser));
    const { router } = renderRoutes('/entrar?voltar=%2Frelatorios');
    await fillAndSubmit();
    await screen.findByRole('heading', { name: 'Página não encontrada' });
    expect(router.state.location.pathname).toBe('/relatorios');
  });

  it.each([
    ['an absolute URL', 'https%3A%2F%2Fevil.example'],
    ['a protocol-relative URL', '%2F%2Fevil.example'],
    ['a backslash host', '%2F%5Cevil.example'],
  ])('ignores %s as the return page (no open redirect)', async (_label, voltar) => {
    mockLogin(Response.json(adminUser));
    server.use(
      http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
    );
    const { router } = renderRoutes(`/entrar?voltar=${voltar}`);
    await fillAndSubmit();
    await screen.findByRole('heading', { level: 1, name: /^Olá/ });
    expect(router.state.location.pathname).toBe('/');
  });

  it('shows the API message for a wrong email or password and keeps what was typed', async () => {
    mockLogin(loginFailure(401, 'invalid_credentials', 'E-mail ou senha incorretos.'));
    renderRoutes('/entrar');
    await fillAndSubmit();
    expect(await inToasts().findByRole('alert')).toHaveTextContent('E-mail ou senha incorretos.');
    expect(screen.getByLabelText('E-mail')).toHaveValue('ana@example.com');
    expect(screen.getByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
    // Only the toast: no second, loose line inside the form.
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('shows the API message when there were too many attempts (429)', async () => {
    mockLogin(
      loginFailure(
        429,
        'rate_limited',
        'Muitas tentativas. Aguarde alguns minutos e tente de novo.',
      ),
    );
    renderRoutes('/entrar');
    await fillAndSubmit();
    expect(await inToasts().findByRole('alert')).toHaveTextContent('Muitas tentativas.');
  });

  it('shows a friendly message on a server error, never the raw error', async () => {
    mockLogin(loginFailure(500, 'internal_error', 'internal server error'));
    renderRoutes('/entrar');
    await fillAndSubmit();
    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Não foi possível entrar agora. Tente novamente.',
    );
    expect(screen.queryByText(/internal server error/)).not.toBeInTheDocument();
  });

  it('shows a friendly message when the network is down', async () => {
    server.use(http.post('*/api/auth/login', () => HttpResponse.error()));
    renderRoutes('/entrar');
    await fillAndSubmit();
    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Não foi possível entrar agora. Tente novamente.',
    );
  });

  it('disables the button while sending', async () => {
    server.use(http.post('*/api/auth/login', () => new Promise(() => {})));
    renderRoutes('/entrar');
    await fillAndSubmit();
    expect(await screen.findByRole('button', { name: 'Entrando…' })).toBeDisabled();
  });
});
