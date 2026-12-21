import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { errorBody } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { useNativeMultipart } from '@/test/native-multipart';
import { inToasts } from '@/test/render-routes';
import {
  ANA,
  BRUNO,
  card,
  checklistRow,
  listRow,
  mockChecklist,
  mockParticipantList,
  openParticipants,
  participationOf,
  summary,
  version,
} from './participant-fixtures';
import { mockWrite, useFixedToday } from './test-fixtures';
import type { TravelAuthorizationVersion } from '@escolinha/api-client';

useFixedToday();
useNativeMultipart();

const pendingRow = checklistRow(ANA, {
  rsvp: 'yes',
  travelAuthorization: { required: true, status: 'pending', overdue: false },
});

function mockVersions(versions: () => TravelAuthorizationVersion[]) {
  server.use(
    http.get('*/api/participations/:id/travel-authorizations', () =>
      HttpResponse.json(summary(versions())),
    ),
  );
}

async function openReview(options: Parameters<typeof openParticipants>[0] = {}) {
  const rendered = await openParticipants(options);
  await rendered.user.click(
    within(await card('Ana Lima')).getByRole('button', { name: 'Ver autorização' }),
  );
  const dialog = screen.getByRole('dialog', { name: 'Autorização de viagem de Ana Lima' });
  await within(dialog).findByRole('list', { name: 'Versões' });
  return { ...rendered, dialog };
}

describe('the checklist of management', () => {
  it('shows documents, CBAt, authorization and "Pronto"', async () => {
    mockChecklist(() => [
      checklistRow(ANA, {
        rsvp: 'yes',
        travelAuthorization: { required: true, status: 'missing', overdue: true },
        checklist: {
          documents: [
            { documentTypeId: 'doc-1', name: 'Atestado médico', status: 'expired' },
            { documentTypeId: 'doc-2', name: 'RG', status: 'approved' },
          ],
          cbatWarnings: ['cbat_number_missing'],
          ready: false,
        },
      }),
      checklistRow(BRUNO, {
        rsvp: 'yes',
        travelAuthorization: { required: false, status: 'missing', overdue: false },
        checklist: {
          documents: [{ documentTypeId: 'doc-2', name: 'RG', status: 'approved' }],
          cbatWarnings: [],
          ready: true,
        },
      }),
    ]);
    await openParticipants();
    const ana = await card('Ana Lima');
    expect(within(ana).getByText('Atestado médico: Vencido')).toBeVisible();
    expect(within(ana).getByText('Sem número de registro CBAt')).toBeVisible();
    expect(within(ana).getByText('Não enviada')).toBeVisible();
    expect(within(ana).getByText('Atrasada')).toBeVisible();
    expect(within(ana).getByText('Com pendências')).toBeVisible();
    expect(within(ana).queryByText('Pronto')).toBeNull();
    // Nothing was sent: there is nothing to see.
    expect(within(ana).queryByRole('button', { name: 'Ver autorização' })).toBeNull();

    const bruno = await card('Bruno Souza');
    expect(within(bruno).getByText('Aprovados')).toBeVisible();
    expect(within(bruno).getByText('Sem avisos')).toBeVisible();
    expect(within(bruno).getByText('Não exigida')).toBeVisible();
    expect(within(bruno).getByText('Pronto')).toBeVisible();
  });

  it('is not there for a coach, who never calls the review routes or the queue', async () => {
    const asked: string[] = [];
    server.use(
      http.get('*/api/travel-authorizations', ({ request }) => {
        asked.push(request.url);
        return HttpResponse.json({ authorizations: [] });
      }),
      http.get('*/api/participations/:id/travel-authorizations', ({ request }) => {
        asked.push(request.url);
        return HttpResponse.json(summary());
      }),
    );
    mockParticipantList(() => [listRow(ANA, { rsvp: 'yes' })]);
    await openParticipants({ coach: true });
    const ana = await card('Ana Lima');
    for (const text of [
      'Documentos',
      'CBAt',
      'Autorização',
      'Pronto',
      'Com pendências',
      'Não enviada',
    ]) {
      expect(within(ana).queryByText(text)).toBeNull();
    }
    expect(within(ana).queryByRole('button', { name: 'Ver autorização' })).toBeNull();
    expect(asked).toEqual([]);
  });

  it('follows the view the server answers with, not the role', async () => {
    mockParticipantList(() => [listRow(ANA)]);
    await openParticipants();
    const ana = await card('Ana Lima');
    expect(within(ana).queryByText('Documentos')).toBeNull();
    expect(within(ana).queryByRole('button', { name: 'Ver autorização' })).toBeNull();
  });
});

describe('the review dialog', () => {
  it('lists the versions with their files, dates in Brasília time and notes', async () => {
    mockChecklist(() => [pendingRow]);
    mockVersions(() => [
      version(),
      version({
        id: 'd0000000-0000-4000-8000-000000000001',
        version: 1,
        status: 'resubmit_requested',
        reviewNote: 'Faltou a assinatura.',
        reviewedBy: { name: 'Marta Gestora' },
        reviewedAt: '2026-12-07T13:00:00.000Z',
      }),
    ]);
    const { dialog } = await openReview();
    const second = within(dialog).getByRole('listitem', { name: 'Versão 2' });
    expect(second).toHaveTextContent('Aguardando análise');
    expect(second).toHaveTextContent('Enviada por Rita Lima em 08/12/2026 11:30');
    expect(
      within(second).getByRole('link', {
        name: 'Abrir arquivo da versão 2 (abre em uma nova aba)',
      }),
    ).toHaveAttribute(
      'href',
      expect.stringContaining(
        '/api/travel-authorizations/d0000000-0000-4000-8000-000000000002/file',
      ),
    );
    const first = within(dialog).getByRole('listitem', { name: 'Versão 1' });
    expect(first).toHaveTextContent('Reenvio solicitado');
    expect(first).toHaveTextContent('Faltou a assinatura.');
  });

  it('approves the pending version and reads the screen again', async () => {
    let status: TravelAuthorizationVersion['status'] = 'pending';
    const calls = mockChecklist(() => [pendingRow]);
    mockVersions(() => [version({ status })]);
    const bodies = mockWrite('post', '*/api/travel-authorizations/:id/review', () => {
      status = 'approved';
      return HttpResponse.json(version({ status }));
    });
    const { user, dialog } = await openReview();
    const before = calls.length;
    await user.click(within(dialog).getByRole('button', { name: 'Aprovar' }));
    expect(await inToasts().findByRole('status')).toHaveTextContent('Autorização aprovada.');
    await waitFor(() =>
      expect(within(dialog).queryByRole('button', { name: 'Aprovar' })).toBeNull(),
    );
    expect(bodies).toEqual([{ decision: 'approved' }]);
    await waitFor(() => expect(calls.length).toBeGreaterThan(before));
  });

  it('stays open when the approval takes the athlete out of "Só pendências"', async () => {
    let ready = false;
    mockChecklist(() => [{ ...pendingRow, checklist: { documents: [], cbatWarnings: [], ready } }]);
    mockVersions(() => [version({ status: ready ? 'approved' : 'pending' })]);
    mockWrite('post', '*/api/travel-authorizations/:id/review', () => {
      ready = true;
      return HttpResponse.json(version({ status: 'approved' }));
    });
    const { user } = await openParticipants();
    await card('Ana Lima');
    await user.click(screen.getByLabelText('Só pendências'));
    await user.click(
      within(await card('Ana Lima')).getByRole('button', { name: 'Ver autorização' }),
    );
    await user.click(await screen.findByRole('button', { name: 'Aprovar' }));
    expect(await screen.findByText('Nenhuma pendência.')).toBeVisible();
    expect(await inToasts().findByRole('status')).toHaveTextContent('Autorização aprovada.');
    expect(screen.getByRole('dialog')).toBeVisible();
  });

  it('requires a note to ask for a new upload', async () => {
    mockChecklist(() => [pendingRow]);
    mockVersions(() => [version()]);
    const bodies = mockWrite('post', '*/api/travel-authorizations/:id/review', () =>
      HttpResponse.json(version({ status: 'resubmit_requested' })),
    );
    const { user, dialog } = await openReview();
    await user.click(within(dialog).getByRole('button', { name: 'Pedir novo envio' }));
    await user.type(within(dialog).getByLabelText('O que precisa mudar'), '   ');
    await user.click(within(dialog).getByRole('button', { name: 'Enviar pedido' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Explique o que precisa mudar.');
    expect(bodies).toEqual([]);
    await user.type(within(dialog).getByLabelText('O que precisa mudar'), 'Falta a data. ');
    await user.click(within(dialog).getByRole('button', { name: 'Enviar pedido' }));
    expect(await inToasts().findByRole('status')).toHaveTextContent('Novo envio pedido.');
    expect(bodies).toEqual([{ decision: 'resubmit_requested', note: 'Falta a data.' }]);
  });

  it('only asks for a new upload on an approved version', async () => {
    mockChecklist(() => [pendingRow]);
    mockVersions(() => [version({ status: 'approved' })]);
    const { dialog } = await openReview();
    expect(within(dialog).queryByRole('button', { name: 'Aprovar' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Pedir novo envio' })).toBeVisible();
  });

  it('offers no decision while a new upload is awaited', async () => {
    mockChecklist(() => [pendingRow]);
    mockVersions(() => [version({ status: 'resubmit_requested', reviewNote: 'x' })]);
    const { dialog } = await openReview();
    expect(within(dialog).queryByRole('button', { name: 'Aprovar' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Pedir novo envio' })).toBeNull();
  });

  it('offers no approval on a cancelled event', async () => {
    mockChecklist(() => [pendingRow]);
    mockVersions(() => [version()]);
    const { dialog } = await openReview({ event: { cancelledAt: '2026-12-02T12:00:00.000Z' } });
    expect(within(dialog).queryByRole('button', { name: 'Aprovar' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Pedir novo envio' })).toBeNull();
  });

  it.each([
    [
      'travel_authorization_not_latest',
      'Só a versão mais recente da autorização pode ser analisada.',
    ],
    ['travel_authorization_decided', 'Esta autorização já foi analisada.'],
    ['event_cancelled', 'Este evento foi cancelado.'],
  ])('shows the message of %s and reads the versions again', async (code, message) => {
    mockChecklist(() => [pendingRow]);
    let reads = 0;
    mockVersions(() => {
      reads += 1;
      return [version()];
    });
    mockWrite('post', '*/api/travel-authorizations/:id/review', () =>
      HttpResponse.json(errorBody(code, message), { status: 409 }),
    );
    const { user, dialog } = await openReview();
    await user.click(within(dialog).getByRole('button', { name: 'Aprovar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    await waitFor(() => expect(reads).toBe(2));
  });

  it('has an error state that can be tried again', async () => {
    mockChecklist(() => [pendingRow]);
    server.use(
      http.get(
        '*/api/participations/:id/travel-authorizations',
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    const { user } = await openParticipants();
    await user.click(
      within(await card('Ana Lima')).getByRole('button', { name: 'Ver autorização' }),
    );
    const dialog = screen.getByRole('dialog');
    expect(
      await within(dialog).findByText('Não foi possível carregar a autorização.'),
    ).toBeVisible();
    mockVersions(() => [version({ participationId: participationOf(ANA) })]);
    await user.click(within(dialog).getByRole('button', { name: 'Tentar novamente' }));
    expect(await within(dialog).findByRole('list', { name: 'Versões' })).toBeVisible();
  });
});

describe('management sends the term for a family (paper delivered in person)', () => {
  const SEND = 'Enviar autorização';
  const missing = checklistRow(ANA, { rsvp: 'yes' });
  const withStatus = (status: 'pending' | 'approved' | 'resubmit_requested', required = true) =>
    checklistRow(ANA, {
      rsvp: 'yes',
      travelAuthorization: { required, status, overdue: false },
    });

  function mockUpload(done: () => void = () => undefined) {
    const uploads: { participation: unknown; name: string | undefined }[] = [];
    server.use(
      http.post('*/api/participations/:id/travel-authorizations', async ({ request, params }) => {
        const file = (await request.formData()).get('file') as File | null;
        uploads.push({ participation: params.id, name: file?.name });
        done();
        return HttpResponse.json(version(), { status: 201 });
      }),
    );
    return uploads;
  }

  const pdf = () => new File([new Uint8Array(10)], 'termo.pdf', { type: 'application/pdf' });

  it('from the card of a participant with no term', async () => {
    let row = missing;
    mockChecklist(() => [row]);
    const uploads = mockUpload(() => {
      row = withStatus('pending');
    });
    const { user } = await openParticipants();
    const ana = await card('Ana Lima');
    await user.upload(within(ana).getByLabelText(SEND), pdf());
    expect(await inToasts().findByRole('status')).toHaveTextContent('Autorização enviada.');
    expect(uploads).toEqual([{ participation: participationOf(ANA), name: 'termo.pdf' }]);
    await waitFor(() => expect(within(ana).queryByLabelText(SEND)).toBeNull());
  });

  it('from the card of a participant who must send it again', async () => {
    mockChecklist(() => [withStatus('resubmit_requested')]);
    await openParticipants();
    expect(within(await card('Ana Lima')).getByLabelText(SEND)).toBeInTheDocument();
  });

  it.each([
    ['pending', withStatus('pending'), {}],
    ['approved', withStatus('approved'), {}],
    ['not required', withStatus('resubmit_requested', false), {}],
    ['on a cancelled event', missing, { cancelledAt: '2026-12-02T12:00:00.000Z' }],
  ])('is not offered when %s', async (_name, row, event) => {
    mockChecklist(() => [row]);
    await openParticipants({ event });
    expect(within(await card('Ana Lima')).queryByLabelText(SEND)).toBeNull();
  });

  it('is never offered to a coach', async () => {
    mockParticipantList(() => [listRow(ANA, { rsvp: 'yes' })]);
    await openParticipants({ coach: true });
    expect(within(await card('Ana Lima')).queryByLabelText(SEND)).toBeNull();
  });

  it('from inside the review dialog', async () => {
    mockChecklist(() => [withStatus('resubmit_requested')]);
    server.use(
      http.get('*/api/participations/:id/travel-authorizations', () =>
        HttpResponse.json({
          ...summary([version({ status: 'resubmit_requested', reviewNote: 'x' })]),
          canUpload: true,
        }),
      ),
    );
    const uploads = mockUpload();
    const { user, dialog } = await openReview();
    await user.upload(within(dialog).getByLabelText(SEND), pdf());
    expect(await inToasts().findByRole('status')).toHaveTextContent('Autorização enviada.');
    expect(uploads).toHaveLength(1);
  });
});
