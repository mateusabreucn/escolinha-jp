import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { adminUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  guardianUser,
  managementUser,
  mockCatalogs,
  mockGuardians,
  mockHealth,
  mockProfile,
  mockSocioeconomic,
  profile,
  selfUser,
} from './test-fixtures';

const PATH = `/atletas/${ATHLETE_ID}`;
const INVITE_PATH = `/api/athletes/${ATHLETE_ID}/invite`;
const ADULT = profile({ birthDate: '2000-03-01' });

function mockInvite(answer: () => Response) {
  const calls: string[] = [];
  server.use(
    http.post(`*${INVITE_PATH}`, () => {
      calls.push('post');
      return answer();
    }),
  );
  return calls;
}

beforeEach(() => {
  mockSession(managementUser);
  mockCatalogs();
  mockProfile(ADULT);
  mockHealth();
  mockSocioeconomic();
  mockGuardians();
});

describe('The athlete’s own invite', () => {
  it.each([
    ['management', managementUser],
    ['an admin', adminUser],
  ])('is offered to %s for an adult athlete', async (_who, actor) => {
    mockSession(actor);
    renderRoutes(PATH);
    expect(await screen.findByRole('button', { name: 'Enviar convite' })).toBeInTheDocument();
  });

  it('is not offered for a minor', async () => {
    mockProfile(profile());
    renderRoutes(PATH);
    await screen.findByRole('heading', { level: 1, name: 'Maria Souza' });
    expect(screen.queryByRole('button', { name: 'Enviar convite' })).not.toBeInTheDocument();
  });

  it('is not offered when there is no birth date (counts as a minor)', async () => {
    mockProfile(profile({ birthDate: null }));
    renderRoutes(PATH);
    await screen.findByRole('heading', { level: 1, name: 'Maria Souza' });
    expect(screen.queryByRole('button', { name: 'Enviar convite' })).not.toBeInTheDocument();
  });

  it.each([
    ['a guardian', guardianUser],
    ['the athlete', selfUser],
  ])('is not offered to %s', async (_who, actor) => {
    mockSession(actor);
    renderRoutes(PATH);
    await screen.findByRole('heading', { level: 1, name: 'Maria Souza' });
    expect(screen.queryByRole('button', { name: 'Enviar convite' })).not.toBeInTheDocument();
  });

  it('calls POST /athletes/:id/invite and says where the invite went', async () => {
    const user = userEvent.setup();
    const calls = mockInvite(() =>
      HttpResponse.json({ loginStatus: 'invited', email: 'maria@example.com', resent: false }),
    );
    renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Enviar convite' }));

    expect(await inToasts().findByText('Convite enviado para maria@example.com.')).toBeVisible();
    expect(calls).toHaveLength(1);
  });

  it('says "reenviado" when the invite was resent', async () => {
    const user = userEvent.setup();
    mockInvite(() =>
      HttpResponse.json({ loginStatus: 'invited', email: 'maria@example.com', resent: true }),
    );
    renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Enviar convite' }));

    expect(await inToasts().findByText('Convite reenviado para maria@example.com.')).toBeVisible();
  });

  it.each([
    ['athlete_minor', 'Atleta menor de idade: convide um responsável.'],
    ['has_login', 'Esta pessoa já tem acesso ao sistema.'],
    ['no_contact_email', 'Esta pessoa não tem e-mail de contato cadastrado.'],
    ['email_conflict', 'Outra pessoa já usa este e-mail para entrar.'],
  ])('shows %s in pt-BR', async (code, message) => {
    const user = userEvent.setup();
    mockInvite(() => HttpResponse.json(errorBody(code, message), { status: 409 }));
    renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Enviar convite' }));

    expect(await inToasts().findByRole('alert')).toHaveTextContent(message);
  });

  it('shows a generic message for an unexpected error', async () => {
    const user = userEvent.setup();
    mockInvite(() => HttpResponse.json(errorBody('internal', 'boom'), { status: 500 }));
    renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Enviar convite' }));

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Não foi possível enviar o convite. Tente novamente.',
    );
  });
});
