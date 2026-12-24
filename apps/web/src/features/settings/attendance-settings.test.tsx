import { getApiAttendanceReportQueryKey, type AttendanceSettings } from '@escolinha/api-client';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { managementUser } from '@/features/athletes/test-fixtures';
import { holdAnswer } from '@/features/attendance/justification-fixtures';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';

const PATH = '/configuracoes/frequencia';
const WARNING = 'Sem e-mail de avisos, o relatório mensal não será enviado.';
const REPORT_KEY = getApiAttendanceReportQueryKey({ query: { month: '2026-12' } });

const SETTINGS: AttendanceSettings = {
  lowAttendanceThreshold: 60,
  lowAttendanceMinDays: 3,
  noticeEmail: 'gestao@example.org',
};

/** `GET` answers with the stored settings; `PATCH` merges into them unless `answer` is given. */
function mockSettings(
  initial: AttendanceSettings = SETTINGS,
  answer?: () => Response | Promise<Response>,
) {
  const state = { settings: initial, reads: 0 };
  const sent: unknown[] = [];
  server.use(
    http.get('*/api/settings/attendance', () => {
      state.reads += 1;
      return HttpResponse.json(state.settings);
    }),
    http.patch('*/api/settings/attendance', async ({ request }) => {
      const body = (await request.json()) as Partial<AttendanceSettings> & { noticeEmail?: string };
      sent.push(body);
      if (answer) return answer();
      state.settings = {
        ...state.settings,
        ...body,
        ...(body.noticeEmail === '' ? { noticeEmail: null } : {}),
      };
      return HttpResponse.json(state.settings);
    }),
  );
  return { state, sent };
}

const threshold = () => screen.findByLabelText('Frequência mínima (%)');
const minDays = () => screen.getByLabelText('Mínimo de dias esperados');
const email = () => screen.getByLabelText('E-mail de avisos da gestão');
const save = () => screen.getByRole('button', { name: 'Salvar' });

type User = ReturnType<typeof userEvent.setup>;

async function replace(user: User, field: HTMLElement, value: string) {
  await user.clear(field);
  if (value !== '') await user.type(field, value);
}

beforeEach(() => mockSession(managementUser));

describe('Configurações → "Frequência e avisos": who sees it', () => {
  it.each([
    ['management', managementUser],
    ['an admin', adminUser],
  ])('is offered to %s from Configurações', async (_, user) => {
    mockSession(user);
    mockSettings();
    const typing = userEvent.setup();
    renderRoutes('/configuracoes');

    const link = await screen.findByRole('link', { name: /^Frequência e avisos/ });
    expect(link).toHaveAttribute('href', PATH);
    await typing.click(link);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Frequência e avisos' }),
    ).toBeVisible();
    expect(await threshold()).toHaveValue(60);
    expect(minDays()).toHaveValue(3);
    expect(email()).toHaveValue('gestao@example.org');
  });

  it('refuses a coach without reading the settings', async () => {
    mockSession(coachUser);
    const { state } = mockSettings();
    renderRoutes(PATH);

    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
    expect(screen.queryByLabelText('Frequência mínima (%)')).not.toBeInTheDocument();
    expect(state.reads).toBe(0);
  });
});

describe('the warning about the notice email', () => {
  it('says the monthly report will not be sent when there is no email', async () => {
    mockSettings({ ...SETTINGS, noticeEmail: null });
    renderRoutes(PATH);

    await threshold();
    expect(email()).toHaveValue('');
    expect(screen.getByText(WARNING)).toBeVisible();
    expect(email()).toHaveAccessibleDescription(new RegExp(WARNING.slice(0, -1)));
  });

  it('follows the field as it is typed and cleared', async () => {
    mockSettings();
    const user = userEvent.setup();
    renderRoutes(PATH);
    await threshold();
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();

    await user.clear(email());

    expect(screen.getByText(WARNING)).toBeVisible();
    await user.type(email(), 'nova@example.org');
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
  });
});

describe('saving the settings', () => {
  it('sends only what changed, confirms and makes the report stale', async () => {
    const { sent } = mockSettings();
    const user = userEvent.setup();
    const { queryClient } = renderRoutes(PATH);
    queryClient.setQueryData(REPORT_KEY, { seeded: true });
    await replace(user, await threshold(), '75');

    await user.click(save());

    expect(await inToasts().findByText('Configurações salvas.')).toBeVisible();
    expect(sent).toEqual([{ lowAttendanceThreshold: 75 }]);
    expect(await threshold()).toHaveValue(75);
    expect(queryClient.getQueryState(REPORT_KEY)?.isInvalidated).toBe(true);
  });

  it('sends the minimum days and an emptied email, and keeps the warning', async () => {
    const { sent } = mockSettings();
    const user = userEvent.setup();
    renderRoutes(PATH);
    await threshold();
    await replace(user, minDays(), '5');
    await user.clear(email());

    await user.click(save());

    expect(await inToasts().findByText('Configurações salvas.')).toBeVisible();
    expect(sent).toEqual([{ lowAttendanceMinDays: 5, noticeEmail: '' }]);
    expect(email()).toHaveValue('');
    expect(screen.getByText(WARNING)).toBeVisible();
  });

  it('sends the email without the spaces around it', async () => {
    const { sent } = mockSettings();
    const user = userEvent.setup();
    renderRoutes(PATH);
    await threshold();
    // A `type="email"` input strips the spaces around its value before the form sees it, in jsdom
    // and in the browsers. The trim guards a value that gets in some other way, so the field
    // here reports its value as it was handed over.
    const field = email();
    Object.defineProperty(field, 'value', {
      configurable: true,
      get: () => '  nova@example.org  ',
    });
    fireEvent.input(field);

    await user.click(save());

    expect(await inToasts().findByText('Configurações salvas.')).toBeVisible();
    expect(sent).toEqual([{ noticeEmail: 'nova@example.org' }]);
  });

  it('sends nothing when nothing changed', async () => {
    const { sent } = mockSettings();
    const user = userEvent.setup();
    renderRoutes(PATH);
    await threshold();

    await user.click(save());

    expect(await inToasts().findByText('Nenhuma alteração para salvar.')).toBeVisible();
    expect(sent).toHaveLength(0);
  });

  it.each([
    [
      '0',
      '3',
      'gestao@example.org',
      'Frequência mínima (%)',
      'Informe um número inteiro de 1 a 100.',
    ],
    [
      '101',
      '3',
      'gestao@example.org',
      'Frequência mínima (%)',
      'Informe um número inteiro de 1 a 100.',
    ],
    [
      '',
      '3',
      'gestao@example.org',
      'Frequência mínima (%)',
      'Informe um número inteiro de 1 a 100.',
    ],
    [
      '60',
      '0',
      'gestao@example.org',
      'Mínimo de dias esperados',
      'Informe um número inteiro de 1 a 31.',
    ],
    [
      '60',
      '32',
      'gestao@example.org',
      'Mínimo de dias esperados',
      'Informe um número inteiro de 1 a 31.',
    ],
    ['60', '3', 'gestao', 'E-mail de avisos da gestão', 'Informe um e-mail válido.'],
  ])('refuses %s %% / %s days / %s before calling the API', async (a, b, c, label, message) => {
    const { sent } = mockSettings();
    const user = userEvent.setup();
    renderRoutes(PATH);
    await replace(user, await threshold(), a);
    await replace(user, minDays(), b);
    await replace(user, email(), c);

    await user.click(save());

    expect(screen.getByLabelText(label)).toHaveAccessibleDescription(new RegExp(message));
    expect(sent).toHaveLength(0);
  });

  it.each([
    [400, 'validation_failed', 'Confira os dados informados.', 'Confira os dados informados.'],
    [403, 'forbidden', 'x', 'Você não tem permissão para fazer isto.'],
    [500, 'internal_error', 'boom', 'Não foi possível salvar as configurações. Tente novamente.'],
  ])('shows a pt-BR message on %i and keeps what was typed', async (status, code, api, shown) => {
    mockSettings(SETTINGS, () => HttpResponse.json(errorBody(code, api), { status }));
    const user = userEvent.setup();
    renderRoutes(PATH);
    await replace(user, await threshold(), '80');

    await user.click(save());

    expect(await inToasts().findByText(shown)).toBeVisible();
    expect(await threshold()).toHaveValue(80);
    expect(screen.queryByText('boom')).not.toBeInTheDocument();
  });

  it('still makes the report stale when the page is left before the answer', async () => {
    const { held, release } = holdAnswer();
    let received = false;
    mockSettings(SETTINGS, async () => {
      received = true;
      await held;
      return HttpResponse.json({ ...SETTINGS, lowAttendanceThreshold: 75 });
    });
    const user = userEvent.setup();
    const { queryClient, router } = renderRoutes(PATH);
    queryClient.setQueryData(REPORT_KEY, { seeded: true });
    await replace(user, await threshold(), '75');
    await user.click(save());
    await waitFor(() => expect(received).toBe(true));
    await user.click(
      within(screen.getByRole('main')).getByRole('link', { name: 'Voltar às configurações' }),
    );
    await screen.findByRole('list', { name: 'Cadastros' });
    expect(router.state.location.pathname).toBe('/configuracoes');

    release();

    await waitFor(() => expect(queryClient.getQueryState(REPORT_KEY)?.isInvalidated).toBe(true));
  });
});

describe('the settings screen states', () => {
  it('has loading and error states', async () => {
    server.use(
      http.get('*/api/settings/attendance', () =>
        HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    renderRoutes(PATH);
    expect(await screen.findByText('Não foi possível carregar as configurações.')).toBeVisible();

    mockSettings();
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await threshold()).toHaveValue(60);
  });
});
