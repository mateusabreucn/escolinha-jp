import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardianUser, managementUser } from '@/features/athletes/test-fixtures';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import { justification, mockQueue, useFixedToday } from './justification-fixtures';
import {
  ANA_ID,
  BRUNO_ID,
  JUMPS_ID,
  mockMonth,
  mockReport,
  mockReportGroups,
  report,
} from './report-fixtures';
import { inList, pick } from '@/test/select';

useFixedToday();

beforeEach(() => {
  mockSession(managementUser);
  mockReportGroups();
  mockMonth();
});

const UNKNOWN_GROUP_ID = '0198c7a0-0000-7000-8000-00000000ffff';

const page = () => screen.findByRole('heading', { level: 1, name: 'Frequência' });
const rows = () => screen.findByRole('list', { name: 'Frequência dos atletas' });
const row = async (name: string) => within(await rows()).getByRole('listitem', { name });

describe('/frequencia: who opens it', () => {
  it.each([
    ['management', managementUser],
    ['a coach', coachUser],
  ])('shows the report to %s', async (_, user) => {
    mockSession(user);
    mockReport();
    renderRoutes('/frequencia');

    expect(await page()).toBeVisible();
    expect(await row('Ana Lima')).toBeVisible();
  });

  it('refuses a guardian, without asking for the report, the month or the queue', async () => {
    mockSession(guardianUser);
    const { asked } = mockReport();
    const months = mockMonth();
    const queue = mockQueue(() => []);
    renderRoutes('/frequencia');

    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(asked).toHaveLength(0);
    expect(months.asked).toHaveLength(0);
    expect(queue.count).toBe(0);
  });
});

describe('/frequencia: month and group', () => {
  it('opens on the current month and moves between months, never past the current one', async () => {
    const { asked } = mockReport();
    const user = userEvent.setup();
    const { router } = renderRoutes('/frequencia');

    expect(await screen.findByRole('heading', { name: 'Dezembro de 2026' })).toBeVisible();
    await waitFor(() => expect(asked).toEqual([{ month: '2026-12' }]));
    expect(screen.getByRole('button', { name: 'Próximo mês' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Mês anterior' }));

    expect(await screen.findByRole('heading', { name: 'Novembro de 2026' })).toBeVisible();
    expect(router.state.location.search).toBe('?mes=2026-11');
    await waitFor(() => expect(asked.at(-1)).toEqual({ month: '2026-11' }));
  });

  it.each(['2027-03', 'junho'])('falls back to the current month for ?mes=%s', async (mes) => {
    const { asked } = mockReport();
    renderRoutes(`/frequencia?mes=${mes}`);

    expect(await screen.findByRole('heading', { name: 'Dezembro de 2026' })).toBeVisible();
    await waitFor(() => expect(asked).toEqual([{ month: '2026-12' }]));
  });

  it('filters by group, keeps it in the address and goes back to every group', async () => {
    const { asked } = mockReport();
    const user = userEvent.setup();
    const { router } = renderRoutes('/frequencia?mes=2026-11');
    const filter = await screen.findByRole('combobox', { name: 'Grupo' });
    await inList(user, filter, async (list) => {
      await within(list).findByRole('option', { name: 'Saltos' });
      expect(within(list).getByRole('option', { name: 'Fundo (desativado)' })).toBeInTheDocument();
    });

    await pick(user, filter, JUMPS_ID);

    await waitFor(() => expect(asked.at(-1)).toEqual({ month: '2026-11', groupId: JUMPS_ID }));
    expect(router.state.location.search).toBe(`?mes=2026-11&grupo=${JUMPS_ID}`);

    await pick(user, filter, 'Todos os grupos');

    await waitFor(() => expect(router.state.location.search).toBe('?mes=2026-11'));
  });

  it('drops a group id in the address that is not among the groups, once they are loaded', async () => {
    const { asked } = mockReport();
    const user = userEvent.setup();
    renderRoutes(`/frequencia?grupo=${UNKNOWN_GROUP_ID}`);
    const filter = await screen.findByRole('combobox', { name: 'Grupo' });
    await inList(user, filter, (list) => within(list).findByRole('option', { name: 'Saltos' }));

    // The report is asked for the whole month again, without the group that does not exist.
    await waitFor(() => expect(asked.at(-1)).toEqual({ month: '2026-12' }));
    expect(filter).toHaveValue('');
    await inList(user, filter, (list) => {
      expect(
        within(list).queryByRole('option', { name: 'Grupo escolhido' }),
      ).not.toBeInTheDocument();
    });
  });

  it('ignores a group in the address that is not an id', async () => {
    const { asked } = mockReport();
    renderRoutes('/frequencia?grupo=qualquer');

    await rows();
    expect(asked).toEqual([{ month: '2026-12' }]);
    expect(screen.getByRole('combobox', { name: 'Grupo' })).toHaveValue('');
  });
});

describe('/frequencia: the report on a phone', () => {
  it('keeps the order of the API, below the threshold first and highlighted in words', async () => {
    mockReport();
    renderRoutes('/frequencia');

    const items = within(await rows()).getAllByRole('listitem');
    expect(items.map((item) => item.getAttribute('aria-label'))).toEqual([
      'Bruno Alves',
      'Ana Lima',
      'Caio Dias',
    ]);
    const bruno = await row('Bruno Alves');
    expect(within(bruno).getByText('Abaixo do mínimo')).toBeVisible();
    expect(bruno.firstElementChild).toHaveClass('border-danger');
    expect(await row('Ana Lima')).not.toHaveTextContent('Abaixo do mínimo');
    expect(
      screen.getByText(
        'Abaixo do mínimo: menos de 60% de frequência, com pelo menos 3 dias esperados.',
      ),
    ).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows every column of the report and the groups of the athlete', async () => {
    mockReport();
    renderRoutes('/frequencia');

    const bruno = await row('Bruno Alves');
    expect(bruno).toHaveTextContent('25%');
    const counts = within(bruno).getByRole('group', { name: 'Dias no mês' });
    expect(counts).toHaveTextContent('Presenças1');
    expect(counts).toHaveTextContent('Faltas3');
    expect(counts).toHaveTextContent('Faltas justificadas2');
    expect(counts).toHaveTextContent('Dias esperados6');
    expect(await row('Ana Lima')).toHaveTextContent('Saltos, Sub-14 manhã');
    const caio = await row('Caio Dias');
    expect(caio).toHaveTextContent('—');
    expect(caio).toHaveTextContent('Sem grupo');
  });

  it('flags incomplete roll calls and pending justifications with the counts of the API', async () => {
    mockReport();
    renderRoutes('/frequencia');

    const bruno = await row('Bruno Alves');
    expect(bruno).toHaveTextContent('2 chamadas incompletas');
    expect(bruno).toHaveTextContent('1 justificativa pendente');
    const caio = await row('Caio Dias');
    expect(caio).toHaveTextContent('1 chamada incompleta');
    expect(caio).toHaveTextContent('3 justificativas pendentes');
    const ana = await row('Ana Lima');
    expect(ana).not.toHaveTextContent('incompleta');
    expect(ana).not.toHaveTextContent('pendente');
  });

  it('links each athlete to their month, the same one on screen', async () => {
    mockReport();
    renderRoutes('/frequencia?mes=2026-11');

    const link = within(await row('Bruno Alves')).getByRole('link', { name: 'Bruno Alves' });
    expect(link).toHaveAttribute('href', `/atletas/${BRUNO_ID}?aba=frequencia&mes=2026-11`);
    expect(link).toHaveClass('min-h-11');
  });
});

describe('/frequencia on a wide screen', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('renders the report as a table', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    mockReport();
    renderRoutes('/frequencia');

    const table = await screen.findByRole('table', { name: 'Frequência dos atletas' });
    for (const name of [
      'Atleta',
      'Presenças',
      'Faltas',
      'Faltas justificadas',
      'Dias esperados',
      'Frequência',
      'Pendências',
    ]) {
      expect(within(table).getByRole('columnheader', { name })).toBeInTheDocument();
    }
    const bruno = within(table).getByRole('row', { name: /Bruno Alves/ });
    expect(within(bruno).getByText('Abaixo do mínimo')).toBeVisible();
    expect(bruno).toHaveTextContent('2 chamadas incompletas');
    expect(within(bruno).getByRole('link', { name: 'Bruno Alves' })).toHaveAttribute(
      'href',
      `/atletas/${BRUNO_ID}?aba=frequencia&mes=2026-12`,
    );
    expect(within(table).getByRole('row', { name: /Ana Lima/ })).toHaveTextContent('89%');
    expect(screen.queryByRole('list', { name: 'Frequência dos atletas' })).not.toBeInTheDocument();
  });
});

describe('/frequencia: states of the report', () => {
  it('shows a loading line', async () => {
    server.use(http.get('*/api/attendance/report', () => new Promise(() => {})));
    renderRoutes('/frequencia');

    await page();
    expect(await screen.findByText('Carregando…')).toBeVisible();
  });

  it('says when there is nobody in the month, and in the group', async () => {
    mockReport(() => report({ rows: [] }));
    const user = userEvent.setup();
    renderRoutes('/frequencia');

    expect(await screen.findByText('Nenhum atleta neste mês.')).toBeVisible();
    const filter = screen.getByRole('combobox', { name: 'Grupo' });
    await inList(user, filter, (list) => within(list).findByRole('option', { name: 'Saltos' }));
    await pick(user, filter, JUMPS_ID);

    expect(await screen.findByText('Nenhum atleta deste grupo neste mês.')).toBeVisible();
  });

  it('offers to try again after an error', async () => {
    server.use(
      http.get('*/api/attendance/report', () =>
        HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    renderRoutes('/frequencia');
    expect(await screen.findByText('Não foi possível carregar o relatório.')).toBeVisible();
    expect(screen.queryByText('boom')).not.toBeInTheDocument();

    mockReport();
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await row('Ana Lima')).toBeVisible();
  });

  it('shows a denied state when the API answers 403', async () => {
    server.use(
      http.get('*/api/attendance/report', () =>
        HttpResponse.json(errorBody('forbidden', 'x'), { status: 403 }),
      ),
    );
    renderRoutes('/frequencia');

    expect(await screen.findByText('Você não tem permissão para ver isto.')).toBeVisible();
  });
});

describe('"Exportar CSV"', () => {
  const created: Blob[] = [];
  const clicked: { href: string; download: string }[] = [];
  const original = {
    create: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
    revoke: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL'),
  };

  beforeEach(() => {
    created.length = 0;
    clicked.length = 0;
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: (blob: Blob) => {
        created.push(blob);
        return 'blob:frequencia';
      },
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: () => undefined,
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      // Router links are anchors too: only a download is recorded.
      if (this.download) clicked.push({ href: this.href, download: this.download });
    });
  });

  afterEach(() => {
    for (const [name, descriptor] of [
      ['createObjectURL', original.create],
      ['revokeObjectURL', original.revoke],
    ] as const) {
      if (descriptor) Object.defineProperty(URL, name, descriptor);
      else Reflect.deleteProperty(URL, name);
    }
  });

  const CSV = '﻿Atleta;Grupos\r\nAna Lima;Saltos\r\n';

  function mockCsv(
    answer: () => Response = () =>
      new HttpResponse(new TextEncoder().encode(CSV), {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': 'attachment; filename="frequencia-2026-11.csv"',
        },
      }),
  ) {
    const asked: Record<string, string>[] = [];
    server.use(
      http.get('*/api/attendance/report.csv', ({ request }) => {
        asked.push(Object.fromEntries(new URL(request.url).searchParams));
        return answer();
      }),
    );
    return asked;
  }

  const exportButton = () => screen.findByRole('button', { name: 'Exportar CSV' });

  it('downloads the file of the month and group on screen, byte for byte', async () => {
    mockReport();
    const asked = mockCsv();
    const user = userEvent.setup();
    renderRoutes(`/frequencia?mes=2026-11&grupo=${JUMPS_ID}`);

    await user.click(await exportButton());

    await waitFor(() => expect(clicked).toHaveLength(1));
    expect(asked).toEqual([{ month: '2026-11', groupId: JUMPS_ID }]);
    expect(clicked[0]).toEqual({ href: 'blob:frequencia', download: 'frequencia-2026-11.csv' });
    const bytes = new Uint8Array(await created[0]!.arrayBuffer());
    // The BOM is what makes Excel read the accents.
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes).toHaveLength(new TextEncoder().encode(CSV).length);
  });

  it('saves the file under the name the API suggests, not the usual one', async () => {
    mockReport();
    mockCsv(
      () =>
        new HttpResponse(new TextEncoder().encode(CSV), {
          headers: {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': 'attachment; filename="relatorio-saltos.csv"',
          },
        }),
    );
    const user = userEvent.setup();
    renderRoutes('/frequencia');

    await user.click(await exportButton());

    await waitFor(() => expect(clicked).toHaveLength(1));
    expect(clicked[0]?.download).toBe('relatorio-saltos.csv');
  });

  it('names the file after the month when the API suggests no name', async () => {
    mockReport();
    mockCsv(
      () =>
        new HttpResponse(new TextEncoder().encode(CSV), {
          headers: { 'content-type': 'text/csv; charset=utf-8' },
        }),
    );
    const user = userEvent.setup();
    renderRoutes('/frequencia?mes=2026-11');

    await user.click(await exportButton());

    await waitFor(() => expect(clicked).toHaveLength(1));
    expect(clicked[0]?.download).toBe('frequencia-2026-11.csv');
  });

  it('asks for the whole month when no group is chosen', async () => {
    mockReport();
    const asked = mockCsv();
    const user = userEvent.setup();
    renderRoutes('/frequencia');

    await user.click(await exportButton());

    await waitFor(() => expect(asked).toEqual([{ month: '2026-12' }]));
  });

  it.each([
    [
      'refused',
      () => HttpResponse.json(errorBody('forbidden', 'x'), { status: 403 }),
      'Você não tem permissão para exportar este relatório.',
    ],
    [
      'failed',
      () => HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
      'Não foi possível exportar o CSV de dezembro de 2026. Tente novamente.',
    ],
    [
      'unanswered',
      () => HttpResponse.error(),
      'Não foi possível exportar o CSV de dezembro de 2026. Tente novamente.',
    ],
    [
      'answered with a page instead of the file',
      () => new HttpResponse('<html></html>', { headers: { 'content-type': 'text/html' } }),
      'Não foi possível exportar o CSV de dezembro de 2026. Tente novamente.',
    ],
  ])('says so in pt-BR and saves nothing when the download is %s', async (_, answer, message) => {
    mockReport();
    mockCsv(answer);
    const user = userEvent.setup();
    const { router } = renderRoutes('/frequencia');

    await user.click(await exportButton());

    expect(await inToasts().findByText(message)).toBeVisible();
    expect(created).toHaveLength(0);
    expect(clicked).toHaveLength(0);
    expect(router.state.location.pathname).toBe('/frequencia');
    expect(screen.getByRole('button', { name: 'Exportar CSV' })).toBeEnabled();
  });
});

describe('/frequencia: the "Justificativas" tab', () => {
  const pending = justification({
    athlete: { id: ANA_ID, fullName: 'Ana Lima' },
    canDecide: true,
  });

  it('mounts the decider queue, keeping the month and group in the address', async () => {
    mockReport();
    mockQueue(() => [pending]);
    const user = userEvent.setup();
    const { router } = renderRoutes('/frequencia?mes=2026-11');

    const tab = await screen.findByRole('tab', { name: /^Justificativas/ });
    expect(screen.getByRole('tab', { name: 'Relatório' })).toHaveAttribute('aria-selected', 'true');
    await user.click(tab);

    const queue = await screen.findByRole('list', { name: 'Justificativas pendentes' });
    expect(within(queue).getByRole('listitem', { name: 'Ana Lima' })).toBeVisible();
    expect(router.state.location.search).toBe('?mes=2026-11&aba=justificativas');
    expect(tab).toHaveAttribute('aria-selected', 'true');

    await user.click(screen.getByRole('tab', { name: 'Relatório' }));

    expect(await screen.findByRole('heading', { name: 'Novembro de 2026' })).toBeVisible();
    expect(router.state.location.search).toBe('?mes=2026-11');
  });

  it('opens straight from ?aba=justificativas', async () => {
    mockQueue(() => [pending]);
    renderRoutes('/frequencia?aba=justificativas');

    expect(await screen.findByRole('list', { name: 'Justificativas pendentes' })).toBeVisible();
  });
});
