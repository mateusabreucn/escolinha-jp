import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { deferred } from '@/test/deferred';
import { anyGreeting } from '@/test/greeting';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import { guardianUser, managementUser, trackRequests } from '@/features/athletes/test-fixtures';
import { queue, queueItem, version } from './test-fixtures';

const QUEUE_PATH = '/api/documents/review-queue';
const FIRST = 'e0000000-0000-4000-8000-000000000001';
const SECOND = 'e0000000-0000-4000-8000-000000000002';

beforeEach(() => {
  mockSession(managementUser);
  server.use(
    http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
  );
});

/** The queue route answers with `current()` and records each request's query string. */
function mockQueue(current: () => ReturnType<typeof queue>) {
  const queries: URLSearchParams[] = [];
  server.use(
    http.get(`*${QUEUE_PATH}`, ({ request }) => {
      queries.push(new URL(request.url).searchParams);
      return HttpResponse.json(current());
    }),
  );
  return queries;
}

const second = () =>
  queueItem({
    id: SECOND,
    athlete: {
      id: 'f0000000-0000-4000-8000-000000000002',
      fullName: 'Pedro Lima',
      registrationNumber: 2,
    },
    documentType: { id: 'a0000000-0000-4000-8000-000000000002', name: 'Comprovante de residência' },
    originalName: 'conta-de-luz.jpg',
    mimeType: 'image/jpeg',
    uploadedAt: '2026-11-22T12:00:00.000Z',
  });

describe('Review queue', () => {
  it('lists the pending documents in the order the API gives (oldest first) with athlete, type and date', async () => {
    mockQueue(() => queue([queueItem(), second()]));
    renderRoutes('/documentos');

    const list = await screen.findByRole('table', { name: 'Documentos para análise' });
    const rows = within(list).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByRole('link', { name: 'Maria Souza' })).toHaveAttribute(
      'href',
      expect.stringContaining('/atletas/'),
    );
    expect(within(rows[0]!).getByText('Documento de identidade do atleta')).toBeVisible();
    expect(within(rows[0]!).getByText(/20\/11\/2026/)).toBeVisible();
    expect(within(rows[1]!).getByText('Pedro Lima')).toBeVisible();
    expect(within(rows[1]!).getByText(/22\/11\/2026/)).toBeVisible();
  });

  it('asks for the first page of 25', async () => {
    const queries = mockQueue(() => queue([queueItem()]));
    renderRoutes('/documentos');
    await screen.findByRole('table', { name: 'Documentos para análise' });
    expect(queries[0]?.get('page')).toBe('1');
    expect(queries[0]?.get('pageSize')).toBe('25');
  });

  it('previews an image inline from the API file route and opens a PDF in a new tab', async () => {
    mockQueue(() => queue([queueItem(), second()]));
    renderRoutes('/documentos');
    await screen.findByRole('table', { name: 'Documentos para análise' });

    const photo = within(screen.getByRole('row', { name: /Pedro Lima/ })).getByRole('img', {
      name: 'Pré-visualização de conta-de-luz.jpg',
    });
    expect(photo.getAttribute('src')).toContain(`/api/documents/${SECOND}/file`);
    expect(photo.getAttribute('src')).not.toMatch(/^blob:/);

    const pdfRow = screen.getByRole('row', { name: /Maria Souza/ });
    expect(within(pdfRow).queryByRole('img')).not.toBeInTheDocument();
    const link = within(pdfRow).getByRole('link', { name: /Abrir rg-maria\.pdf/ });
    expect(link).toHaveAttribute('href', expect.stringContaining(`/api/documents/${FIRST}/file`));
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('shows the file name as plain text', async () => {
    mockQueue(() => queue([queueItem({ originalName: '<b>x</b>.pdf' })]));
    renderRoutes('/documentos');
    const row = await screen.findByRole('row', { name: /Maria Souza/ });
    expect(within(row).getByText(/<b>x<\/b>\.pdf/)).toBeVisible();
    expect(row.querySelector('b')).toBeNull();
  });

  it('approves without leaving the list: posts, refetches and drops the item', async () => {
    let pending = [queueItem(), second()];
    mockQueue(() => queue(pending));
    const approved: string[] = [];
    server.use(
      http.post('*/api/documents/:id/approve', ({ params }) => {
        approved.push(String(params.id));
        pending = pending.filter((doc) => doc.id !== params.id);
        return HttpResponse.json(version({ status: 'approved' }));
      }),
    );
    const user = userEvent.setup();
    renderRoutes('/documentos');
    await screen.findByRole('table', { name: 'Documentos para análise' });

    await user.click(
      within(screen.getByRole('row', { name: /Maria Souza/ })).getByRole('button', {
        name: /^Aprovar/,
      }),
    );

    await waitFor(() =>
      expect(screen.queryByRole('row', { name: /Maria Souza/ })).not.toBeInTheDocument(),
    );
    expect(approved).toEqual([FIRST]);
    expect(screen.getByRole('row', { name: /Pedro Lima/ })).toBeVisible();
  });

  it('requires a note to request a resubmission, then sends it and drops the item', async () => {
    let pending = [queueItem()];
    mockQueue(() => queue(pending));
    const bodies: unknown[] = [];
    server.use(
      http.post('*/api/documents/:id/request-resubmission', async ({ request }) => {
        bodies.push(await request.json());
        pending = [];
        return HttpResponse.json(version({ status: 'resubmit_requested' }));
      }),
    );
    const user = userEvent.setup();
    renderRoutes('/documentos');
    await screen.findByRole('table', { name: 'Documentos para análise' });

    await user.click(screen.getByRole('button', { name: /^Pedir reenvio de/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Pedir reenvio' });
    await user.click(within(dialog).getByRole('button', { name: 'Pedir reenvio' }));
    expect(within(dialog).getByText('Explique o que precisa ser corrigido.')).toBeVisible();
    expect(bodies).toHaveLength(0);

    await user.type(
      within(dialog).getByLabelText('O que precisa ser corrigido'),
      '  Foto cortada  ',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Pedir reenvio' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(bodies).toEqual([{ note: 'Foto cortada' }]);
    expect(await screen.findByText('Nenhum documento aguardando análise.')).toBeVisible();
    expect(screen.getByText(/Quando uma família enviar um documento/)).toBeVisible();
  });

  it.each([
    [
      'not_latest_version',
      'Este documento foi substituído por um envio mais novo. A lista foi atualizada.',
    ],
    ['already_reviewed', 'Este documento já foi analisado. A lista foi atualizada.'],
  ])('on %s refetches the queue and explains in pt-BR (approve)', async (code, message) => {
    let pending = [queueItem(), second()];
    const queries = mockQueue(() => queue(pending));
    server.use(
      http.post('*/api/documents/:id/approve', () => {
        pending = [second()];
        return HttpResponse.json(errorBody(code, 'x'), { status: 409 });
      }),
    );
    const user = userEvent.setup();
    renderRoutes('/documentos');
    await screen.findByRole('table', { name: 'Documentos para análise' });
    const before = queries.length;

    await user.click(
      within(screen.getByRole('row', { name: /Maria Souza/ })).getByRole('button', {
        name: /^Aprovar/,
      }),
    );

    expect(await inToasts().findByRole('alert')).toHaveTextContent(message);
    await waitFor(() => expect(queries.length).toBeGreaterThan(before));
    await waitFor(() =>
      expect(screen.queryByRole('row', { name: /Maria Souza/ })).not.toBeInTheDocument(),
    );
  });

  it('on a 409 while requesting a resubmission closes the dialog, refetches and explains', async () => {
    let pending = [queueItem()];
    const queries = mockQueue(() => queue(pending));
    server.use(
      http.post('*/api/documents/:id/request-resubmission', () => {
        pending = [];
        return HttpResponse.json(errorBody('already_reviewed', 'x'), { status: 409 });
      }),
    );
    const user = userEvent.setup();
    renderRoutes('/documentos');
    await screen.findByRole('table', { name: 'Documentos para análise' });
    const before = queries.length;

    await user.click(screen.getByRole('button', { name: /^Pedir reenvio de/ }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('O que precisa ser corrigido'), 'Foto cortada');
    await user.click(within(dialog).getByRole('button', { name: 'Pedir reenvio' }));

    expect(
      await screen.findByText('Este documento já foi analisado. A lista foi atualizada.'),
    ).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(queries.length).toBeGreaterThan(before));
  });

  it('shows a generic message on an unexpected failure to approve', async () => {
    mockQueue(() => queue([queueItem()]));
    server.use(
      http.post('*/api/documents/:id/approve', () =>
        HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    renderRoutes('/documentos');
    await screen.findByRole('table', { name: 'Documentos para análise' });
    await user.click(screen.getByRole('button', { name: /^Aprovar/ }));
    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Não foi possível concluir a ação. Tente novamente.',
    );
  });

  it('shows the empty state', async () => {
    mockQueue(() => queue([]));
    renderRoutes('/documentos');
    expect(await screen.findByText('Nenhum documento aguardando análise.')).toBeVisible();
  });

  it('shows a loading line, then an error with a retry that works', async () => {
    let calls = 0;
    server.use(
      http.get(`*${QUEUE_PATH}`, () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json(errorBody('internal_error', 'x'), { status: 500 })
          : HttpResponse.json(queue([queueItem()]));
      }),
    );
    const user = userEvent.setup();
    renderRoutes('/documentos');
    expect(await screen.findByText('Não foi possível carregar os documentos.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('table', { name: 'Documentos para análise' })).toBeVisible();
  });

  it('pages through the queue 25 at a time', async () => {
    const queries = mockQueue(() => queue([queueItem()], { total: 30 }));
    const user = userEvent.setup();
    renderRoutes('/documentos');
    await screen.findByText('Página 1 de 2');
    await user.click(screen.getByRole('button', { name: 'Próxima' }));
    await waitFor(() => expect(queries.at(-1)?.get('page')).toBe('2'));
    expect(queries.at(-1)?.get('pageSize')).toBe('25');
  });
});

describe('Review queue: permission', () => {
  it.each([
    ['management', managementUser],
    ['an admin', adminUser],
  ])('shows "Documentos" in both navigations to %s', async (_who, actor) => {
    mockSession(actor);
    mockQueue(() => queue([]));
    renderRoutes('/');
    const navigations = await screen.findAllByRole('navigation', { name: 'Navegação principal' });
    const links = navigations.flatMap((nav) =>
      within(nav).queryAllByRole('link', { name: 'Documentos' }),
    );
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).toHaveAttribute('href', '/documentos');
  });

  it.each([
    ['a guardian', guardianUser],
    ['a coach', coachUser],
  ])('never shows the "Documentos" nav item to %s', async (_who, actor) => {
    mockSession(actor);
    renderRoutes('/');
    await screen.findByRole('heading', { level: 1, name: anyGreeting });
    expect(screen.queryByRole('link', { name: 'Documentos' })).not.toBeInTheDocument();
  });

  it('shows no access and never requests the queue to a guardian who opens /documentos', async () => {
    mockSession(guardianUser);
    const tracked = trackRequests();
    renderRoutes('/documentos');
    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
    tracked.stop();
    expect(tracked.urls).not.toContain(QUEUE_PATH);
  });
});

describe('Review queue: leaving a control while it saves', () => {
  /** The queue lists `pending` until the held write is answered, which empties it. */
  function holdWrite(path: string, status = 200, body: Record<string, unknown> = version()) {
    let pending = [queueItem()];
    mockQueue(() => queue(pending));
    const answer = deferred();
    server.use(
      http.post(path, async () => {
        await answer.promise;
        pending = [];
        return HttpResponse.json(body, { status });
      }),
    );
    return answer;
  }

  async function askForResubmission(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByRole('table', { name: 'Documentos para análise' });
    await user.click(screen.getByRole('button', { name: /^Pedir reenvio de/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Pedir reenvio' });
    await user.type(within(dialog).getByLabelText('O que precisa ser corrigido'), 'Foto cortada');
    await user.click(within(dialog).getByRole('button', { name: 'Pedir reenvio' }));
    await within(dialog).findByRole('button', { name: 'Enviando…' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  }

  it('drops the item after "Cancelar" was used while requesting a resubmission', async () => {
    const answer = holdWrite('*/api/documents/:id/request-resubmission');
    const user = userEvent.setup();
    renderRoutes('/documentos');
    await askForResubmission(user);
    answer.release();

    expect(await screen.findByText('Nenhum documento aguardando análise.')).toBeVisible();
  });

  it('drops the item after "Cancelar" was used and the API said it was already reviewed', async () => {
    const answer = holdWrite(
      '*/api/documents/:id/request-resubmission',
      409,
      errorBody('already_reviewed', 'x'),
    );
    const user = userEvent.setup();
    renderRoutes('/documentos');
    await askForResubmission(user);
    answer.release();

    expect(await screen.findByText('Nenhum documento aguardando análise.')).toBeVisible();
  });

  it('drops the item when the queue was left while approving', async () => {
    const answer = holdWrite('*/api/documents/:id/approve');
    const user = userEvent.setup();
    const { router, queryClient } = renderRoutes('/documentos');
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity } });
    await screen.findByRole('table', { name: 'Documentos para análise' });
    await user.click(screen.getByRole('button', { name: /^Aprovar/ }));
    await screen.findByRole('button', { name: 'Aprovando…' });
    await router.navigate('/');
    await waitFor(() => expect(screen.queryByRole('list')).not.toBeInTheDocument());
    answer.release();
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    await router.navigate('/documentos');

    expect(await screen.findByText('Nenhum documento aguardando análise.')).toBeVisible();
  });
});
