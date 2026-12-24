import {
  getApiPublicSiteQueryKey,
  getApiSiteSettingsQueryKey,
  type FoundationSettings,
} from '@escolinha/api-client';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { managementUser } from '@/features/athletes/test-fixtures';
import { mockSiteApi } from '@/features/site/test-helpers';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';

const PATH = '/configuracoes/fundacao';

const FOUNDATION: FoundationSettings = {
  name: 'Escolinha de Atletismo e Fundação Social JP',
  address: 'Rua 24, nº 636, Bairro Martins, Rio Verde - GO',
  phone: '(64) 99273-7883',
  email: 'escolinhadeatletismojp@gmail.com',
};

const familyUser = {
  id: 'user-family',
  personId: 'person-family',
  fullName: 'Maria Responsável',
  email: 'maria@example.com',
  roles: [],
  derived: { athleteIds: [], guardianOfAthleteIds: ['athlete-1'] },
};

function mockFoundationApi(
  initial: FoundationSettings = FOUNDATION,
  patchAnswer?: (body: Partial<FoundationSettings>) => Response | Promise<Response>,
) {
  const state = { settings: { ...initial }, reads: 0 };
  const sent: Array<Record<string, unknown>> = [];
  server.use(
    http.get('*/api/settings/foundation', () => {
      state.reads += 1;
      return HttpResponse.json(state.settings);
    }),
    http.patch('*/api/settings/foundation', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      sent.push(body);
      if (patchAnswer) return patchAnswer(body);
      state.settings = {
        ...state.settings,
        ...(body as Partial<FoundationSettings>),
      };
      return HttpResponse.json(state.settings);
    }),
  );
  return { state, sent };
}

const nameField = () => screen.findByLabelText('Nome');
const addressField = () => screen.getByLabelText('Endereço');
const phoneField = () => screen.getByLabelText('Telefone');
const emailField = () => screen.getByLabelText('E-mail');
const saveButton = () => screen.getByRole('button', { name: 'Salvar' });

type User = ReturnType<typeof userEvent.setup>;

async function replace(user: User, field: HTMLElement, value: string) {
  await user.clear(field);
  if (value !== '') await user.type(field, value);
}

beforeEach(() => mockSession(managementUser));

describe('Configurações → "Dados da fundação": access control and navigation', () => {
  it.each([
    ['management', managementUser],
    ['an admin', adminUser],
  ])('is offered to %s from Configurações and loads the foundation fields', async (_, user) => {
    mockSession(user);
    mockFoundationApi();
    const actor = userEvent.setup();
    renderRoutes('/configuracoes');

    const link = await screen.findByRole('link', { name: /^Dados da fundação/ });
    expect(link).toHaveAttribute('href', PATH);
    await actor.click(link);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Dados da fundação' }),
    ).toBeVisible();
    expect(await nameField()).toHaveValue(FOUNDATION.name);
    expect(addressField()).toHaveValue(FOUNDATION.address);
    expect(phoneField()).toHaveValue('(64) 99273-7883');
    expect(emailField()).toHaveValue(FOUNDATION.email);
  });

  it.each([
    ['a coach', coachUser],
    ['a family user', familyUser],
  ])('shows the forbidden view to %s without requesting foundation settings', async (_, user) => {
    mockSession(user);
    const { state } = mockFoundationApi();
    renderRoutes(PATH);

    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
    expect(screen.queryByLabelText('Nome')).not.toBeInTheDocument();
    expect(state.reads).toBe(0);
  });
});

describe('Configurações → "Dados da fundação": loading, empty and error states', () => {
  it('shows loading and error states with retry', async () => {
    server.use(
      http.get('*/api/settings/foundation', () =>
        HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    renderRoutes(PATH);

    expect(
      await screen.findByText('Não foi possível carregar os dados da fundação.'),
    ).toBeVisible();
    expect(screen.queryByText('boom')).not.toBeInTheDocument();

    mockFoundationApi();
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await nameField()).toHaveValue(FOUNDATION.name);
  });

  it('shows an empty state note when no foundation fields are filled yet', async () => {
    mockFoundationApi({ name: null, address: null, phone: null, email: null });
    renderRoutes(PATH);

    expect(await nameField()).toHaveValue('');
    expect(addressField()).toHaveValue('');
    expect(phoneField()).toHaveValue('');
    expect(emailField()).toHaveValue('');
    expect(screen.getByText(/ainda não foram preenchidos/i)).toBeVisible();
  });
});

describe('Configurações → "Dados da fundação": editing, masks, validation and saving', () => {
  it('masks the phone as typed and shows no length counter or limit message', async () => {
    mockFoundationApi({ name: null, address: null, phone: null, email: null });
    const user = userEvent.setup();
    renderRoutes(PATH);

    await user.type(await nameField(), 'Escolinha JP');
    await user.type(addressField(), 'Rua Nova, 10');
    await user.type(phoneField(), '64999990000');
    await user.type(emailField(), 'contato@jp.org');

    expect(phoneField()).toHaveValue('(64) 99999-0000');
    expect(screen.queryByText(/^\d+ \/ \d+$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Use no máximo/)).not.toBeInTheDocument();
    expect(await nameField()).toHaveAttribute('maxLength', '120');
    expect(addressField()).toHaveAttribute('maxLength', '300');
    expect(phoneField()).toHaveAttribute('maxLength', '30');
    expect(emailField()).toHaveAttribute('maxLength', '120');
  });

  it('validates required name, phone and email in pt-BR next to each field before calling the API', async () => {
    const { sent } = mockFoundationApi();
    const user = userEvent.setup();
    renderRoutes(PATH);

    await user.clear(await nameField());
    await replace(user, phoneField(), '6499');
    await replace(user, emailField(), 'invalido');
    await user.click(saveButton());

    expect(await nameField()).toHaveAccessibleDescription(/Informe o nome da fundação\./);
    expect(phoneField()).toHaveAccessibleDescription(/Telefone inválido\. Use DDD e número\./);
    expect(emailField()).toHaveAccessibleDescription(/Informe um e-mail válido\./);
    expect(sent).toHaveLength(0);
  });

  it('saves edits, shows "Salvo." with the site refresh note, and invalidates foundation and site queries', async () => {
    const { state, sent } = mockFoundationApi();
    const user = userEvent.setup();
    const { queryClient } = renderRoutes(PATH);

    const siteSettingsKey = getApiSiteSettingsQueryKey();
    const publicSiteKey = getApiPublicSiteQueryKey();
    queryClient.setQueryData(siteSettingsKey, { seeded: true });
    queryClient.setQueryData(publicSiteKey, { seeded: true });

    await replace(user, await nameField(), 'Fundação Social JP');
    await replace(user, addressField(), 'Av. Presidente Vargas, 100');
    await replace(user, phoneField(), '6436211234');
    await replace(user, emailField(), 'contato@escolinhajp.org.br');
    await user.click(saveButton());

    expect(await inToasts().findByText('Salvo.')).toBeVisible();
    expect(
      screen.getByText('Depois de salvar, o site é atualizado em alguns segundos.'),
    ).toBeVisible();
    expect(sent).toEqual([
      {
        name: 'Fundação Social JP',
        address: 'Av. Presidente Vargas, 100',
        phone: '(64) 3621-1234',
        email: 'contato@escolinhajp.org.br',
      },
    ]);
    await waitFor(() => {
      expect(state.reads).toBeGreaterThanOrEqual(2);
      expect(queryClient.getQueryState(siteSettingsKey)?.isInvalidated).toBe(true);
      expect(queryClient.getQueryState(publicSiteKey)?.isInvalidated).toBe(true);
    });
  });

  it('clears optional fields by sending null while keeping the required name', async () => {
    const { sent } = mockFoundationApi();
    const user = userEvent.setup();
    renderRoutes(PATH);

    await nameField();
    await user.clear(addressField());
    await user.clear(phoneField());
    await user.clear(emailField());
    await user.click(saveButton());

    expect(await inToasts().findByText('Salvo.')).toBeVisible();
    expect(sent).toEqual([
      {
        name: FOUNDATION.name,
        address: null,
        phone: null,
        email: null,
      },
    ]);
    expect(addressField()).toHaveValue('');
    expect(phoneField()).toHaveValue('');
    expect(emailField()).toHaveValue('');
  });

  it('shows a server validation error next to the edited field and keeps what was typed', async () => {
    mockFoundationApi(FOUNDATION, () =>
      HttpResponse.json(errorBody('validation_failed', 'Informe um e-mail aceito pelo servidor.'), {
        status: 400,
      }),
    );
    const user = userEvent.setup();
    renderRoutes(PATH);

    await nameField();
    await replace(user, emailField(), 'novo@example.org');
    await user.click(saveButton());

    await waitFor(() => {
      expect(emailField()).toHaveAccessibleDescription(/Informe um e-mail aceito pelo servidor\./);
    });
    expect(emailField()).toHaveValue('novo@example.org');
  });

  it('shows a pt-BR fallback on 500 without leaking raw English text and keeps typed values', async () => {
    mockFoundationApi(FOUNDATION, () =>
      HttpResponse.json(errorBody('internal_error', 'database exploded'), { status: 500 }),
    );
    const user = userEvent.setup();
    renderRoutes(PATH);

    await replace(user, await nameField(), 'Nome Alterado');
    await user.click(saveButton());

    expect(
      await inToasts().findByText('Não foi possível salvar os dados da fundação. Tente novamente.'),
    ).toBeVisible();
    expect(screen.queryByText('database exploded')).not.toBeInTheDocument();
    expect(await nameField()).toHaveValue('Nome Alterado');
  });
});

describe('Configurações → "Dados da fundação": unsaved-changes guard and site refresh flow', () => {
  it('warns before leaving with unsaved edits and allows staying or leaving', async () => {
    mockFoundationApi();
    const user = userEvent.setup();
    const { router } = renderRoutes(PATH);

    await replace(user, await nameField(), 'Nome sem salvar');
    await user.click(
      within(screen.getByRole('main')).getByRole('link', { name: 'Voltar às configurações' }),
    );

    expect(await screen.findByRole('alertdialog', { name: 'Sair sem salvar?' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Continuar editando' }));
    expect(router.state.location.pathname).toBe(PATH);
    expect(await nameField()).toHaveValue('Nome sem salvar');

    await user.click(
      within(screen.getByRole('main')).getByRole('link', { name: 'Voltar às configurações' }),
    );
    await user.click(await screen.findByRole('button', { name: 'Sair sem salvar' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/configuracoes'));
  });

  it('opens from "Textos e fotos" and refreshes the read-only block after saving', async () => {
    const siteMock = mockSiteApi();
    mockFoundationApi(FOUNDATION, (body) => {
      const updated: FoundationSettings = {
        name: body.name ?? FOUNDATION.name,
        address: body.address !== undefined ? body.address : FOUNDATION.address,
        phone: body.phone !== undefined ? body.phone : FOUNDATION.phone,
        email: body.email !== undefined ? body.email : FOUNDATION.email,
      };
      siteMock.state.foundation = {
        ...siteMock.state.foundation,
        name: updated.name,
        address: updated.address,
        phone: updated.phone,
        email: updated.email,
      };
      return HttpResponse.json(updated);
    });

    const user = userEvent.setup();
    const { router } = renderRoutes('/site?aba=textos');

    const foundationSection = await screen.findByRole('region', { name: 'Dados da fundação' });
    const link = within(foundationSection).getByRole('link', { name: /Configurações/i });
    expect(link).toHaveAttribute('href', PATH);

    await user.click(link);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Dados da fundação' }),
    ).toBeVisible();

    await replace(user, await nameField(), 'Fundação Atualizada JP');
    await user.click(saveButton());
    expect(await inToasts().findByText('Salvo.')).toBeVisible();

    await router.navigate('/site?aba=textos');
    await screen.findByRole('heading', { level: 1, name: 'Site' });
    const refreshedSection = await screen.findByRole('region', { name: 'Dados da fundação' });
    expect(await within(refreshedSection).findByText('Fundação Atualizada JP')).toBeVisible();
  });
});
