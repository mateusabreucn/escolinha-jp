import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { errorBody } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';

const SUCCESS =
  'Se houver uma conta com este e-mail, enviaremos as instruções para redefinir a senha.';

async function submit(email = 'maria@example.com') {
  await userEvent.type(screen.getByLabelText('E-mail'), email);
  await userEvent.click(screen.getByRole('button', { name: 'Enviar instruções' }));
}

describe('ForgotPasswordPage', () => {
  it('renders a labelled email field and a link back to the login', () => {
    renderRoutes('/esqueci-a-senha');
    expect(screen.getByRole('heading', { name: 'Esqueci minha senha' })).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail')).toBeEnabled();
    expect(screen.getByRole('link', { name: 'Voltar para entrar' })).toHaveAttribute(
      'href',
      '/entrar',
    );
  });

  it('keeps the back link button-like, without underline', () => {
    renderRoutes('/esqueci-a-senha');
    const link = screen.getByRole('link', { name: 'Voltar para entrar' });
    expect(link).toHaveAttribute('data-slot', 'button');
    expect(link).not.toHaveClass('underline');
  });

  it.each([
    ['', 'Informe o seu e-mail.'],
    ['maria', 'Informe um e-mail válido.'],
  ])('refuses the e-mail "%s" under the field, without calling the API', async (typed, message) => {
    let called = false;
    server.use(
      http.post('*/api/auth/password/forgot', () => {
        called = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoutes('/esqueci-a-senha');
    const email = screen.getByLabelText('E-mail');
    if (typed) await userEvent.type(email, typed);
    await userEvent.click(screen.getByRole('button', { name: 'Enviar instruções' }));
    expect(email).toHaveAccessibleDescription(message);
    expect(email).toBeInvalid();
    expect(email).toHaveFocus();
    expect(called).toBe(false);
  });

  it('posts the email and shows the success message', async () => {
    let body: unknown;
    server.use(
      http.post('*/api/auth/password/forgot', async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoutes('/esqueci-a-senha');
    await submit();
    expect(await screen.findByRole('status')).toHaveTextContent(SUCCESS);
    expect(body).toEqual({ email: 'maria@example.com' });
  });

  it.each([
    [400, 'validation_failed'],
    [403, 'forbidden'],
    [500, 'internal_error'],
  ])('shows the same success message when the API answers %i', async (status, code) => {
    server.use(
      http.post('*/api/auth/password/forgot', () =>
        HttpResponse.json(errorBody(code, 'qualquer coisa'), { status }),
      ),
    );
    renderRoutes('/esqueci-a-senha');
    await submit();
    expect(await screen.findByRole('status')).toHaveTextContent(SUCCESS);
  });

  it('shows the API message when there were too many requests (429)', async () => {
    server.use(
      http.post('*/api/auth/password/forgot', () =>
        HttpResponse.json(errorBody('rate_limited', 'Muitas tentativas. Tente mais tarde.'), {
          status: 429,
        }),
      ),
    );
    renderRoutes('/esqueci-a-senha');
    await submit();
    expect(await inToasts().findByRole('alert')).toHaveTextContent('Muitas tentativas.');
    expect(screen.queryByText(SUCCESS)).not.toBeInTheDocument();
  });

  it('shows an error, not the success message, when the network is down', async () => {
    server.use(http.post('*/api/auth/password/forgot', () => HttpResponse.error()));
    renderRoutes('/esqueci-a-senha');
    await submit();
    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Não foi possível enviar agora. Tente novamente.',
    );
    expect(screen.queryByText(SUCCESS)).not.toBeInTheDocument();
  });
});
