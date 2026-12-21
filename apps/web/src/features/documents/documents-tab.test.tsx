import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { deferred } from '@/test/deferred';
import { server } from '@/test/msw-server';
import { useNativeMultipart } from '@/test/native-multipart';
import { inToasts, renderRoutes } from '@/test/render-routes';
import {
  guardianUser,
  managementUser,
  mockCatalogs,
  mockProfile,
  trackRequests,
} from '@/features/athletes/test-fixtures';
import { derivedUser, maria, mockAthletes } from '@/features/my-area/test-fixtures';
import { ATHLETE_ID, TYPE, entry, folder, mockFolder, version } from './test-fixtures';

useNativeMultipart();

const PATH = `/atletas/${ATHLETE_ID}`;
const FOLDER_PATH = `/api/athletes/${ATHLETE_ID}/documents`;

const identity = { id: TYPE.identity, name: 'Documento de identidade do atleta' };
const residence = { id: TYPE.residence, name: 'Comprovante de residência' };
const medical = {
  id: TYPE.medical,
  name: 'Atestado médico',
  requirement: 'competition' as const,
};

beforeEach(() => {
  mockSession(guardianUser);
  mockCatalogs();
  mockProfile();
  mockFolder(() => folder([entry(identity, 'missing', null)]));
});

async function openFolder(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('tab', { name: 'Documentos' }));
  return screen.findByRole('list', { name: 'Documentos do atleta' });
}

function row(name: string) {
  return screen.getByRole('listitem', { name });
}

function pdf(name = 'rg.pdf', size = 1200) {
  return new File([new Uint8Array(size)], name, { type: 'application/pdf' });
}

describe('Documentos tab: the folder', () => {
  it('shows one row per type with its requirement and a status badge in words', async () => {
    mockFolder(() =>
      folder([
        entry(identity, 'missing', null),
        entry(residence, 'pending', version({ documentTypeId: TYPE.residence })),
        entry(medical, 'approved', version({ documentTypeId: TYPE.medical, status: 'approved' })),
        entry(
          { id: TYPE.guardianId, name: 'Documento do responsável' },
          'expired',
          version({ documentTypeId: TYPE.guardianId, status: 'approved', expiresAt: '2026-01-01' }),
        ),
        entry(
          { id: TYPE.photo, name: 'Foto 3x4', requirement: 'optional' },
          'resubmit_requested',
          version({ status: 'resubmit_requested', reviewNote: 'Foto borrada' }),
        ),
      ]),
    );
    const user = userEvent.setup();
    renderRoutes(PATH);
    await openFolder(user);

    const identityRow = row('Documento de identidade do atleta');
    expect(within(identityRow).getByText('Inscrição')).toBeVisible();
    expect(within(identityRow).getByText('Não enviado')).toBeVisible();
    expect(within(row('Comprovante de residência')).getByText('Aguardando análise')).toBeVisible();
    expect(within(row('Atestado médico')).getByText('Competição')).toBeVisible();
    expect(within(row('Atestado médico')).getByText('Aprovado')).toBeVisible();
    expect(within(row('Documento do responsável')).getByText('Vencido')).toBeVisible();
    expect(within(row('Foto 3x4')).getByText('Opcional')).toBeVisible();
    expect(within(row('Foto 3x4')).getByText('Reenvio solicitado')).toBeVisible();
  });

  it('shows the resubmission note and the file name as plain text', async () => {
    mockFolder(() =>
      folder([
        entry(
          identity,
          'resubmit_requested',
          version({
            status: 'resubmit_requested',
            reviewNote: 'Envie <b>outra</b> foto',
            originalName: '<i>rg</i>.jpg',
          }),
        ),
      ]),
    );
    const user = userEvent.setup();
    renderRoutes(PATH);
    await openFolder(user);

    const item = row('Documento de identidade do atleta');
    expect(within(item).getByText('Envie <b>outra</b> foto')).toBeVisible();
    expect(within(item).getByText('<i>rg</i>.jpg')).toBeVisible();
    expect(item.querySelector('b, i')).toBeNull();
  });

  it('expands older versions and opens each file through the API route', async () => {
    const newId = 'd0000000-0000-4000-8000-0000000000b2';
    const oldId = 'd0000000-0000-4000-8000-0000000000b1';
    mockFolder(() =>
      folder([
        entry(identity, 'pending', version({ id: newId, version: 2, originalName: 'novo.pdf' }), [
          version({
            id: oldId,
            version: 1,
            status: 'resubmit_requested',
            originalName: 'antigo.pdf',
          }),
        ]),
      ]),
    );
    const user = userEvent.setup();
    renderRoutes(PATH);
    await openFolder(user);

    const item = row('Documento de identidade do atleta');
    const current = within(item).getByRole('link', { name: /Abrir novo\.pdf/ });
    expect(current).toHaveAttribute(
      'href',
      expect.stringContaining(`/api/documents/${newId}/file`),
    );
    expect(current).toHaveAttribute('target', '_blank');

    expect(within(item).queryByText('antigo.pdf')).not.toBeVisible();
    await user.click(within(item).getByText('Versões anteriores (1)'));
    expect(within(item).getByText('antigo.pdf')).toBeVisible();
    expect(within(item).getByRole('link', { name: /Abrir antigo\.pdf/ })).toHaveAttribute(
      'href',
      expect.stringContaining(`/api/documents/${oldId}/file`),
    );
  });

  it('says so when no document type applies', async () => {
    mockFolder(() => folder([]));
    const user = userEvent.setup();
    renderRoutes(PATH);
    await user.click(await screen.findByRole('tab', { name: 'Documentos' }));
    expect(await screen.findByText('Nenhum documento é necessário no momento.')).toBeVisible();
  });

  it('shows an error with a retry that works', async () => {
    let calls = 0;
    server.use(
      http.get(`*${FOLDER_PATH}`, () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json(errorBody('internal_error', 'x'), { status: 500 })
          : HttpResponse.json(folder([entry(identity, 'missing', null)]));
      }),
    );
    const user = userEvent.setup();
    renderRoutes(PATH);
    await user.click(await screen.findByRole('tab', { name: 'Documentos' }));
    expect(await screen.findByText('Não foi possível carregar os documentos.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('list', { name: 'Documentos do atleta' })).toBeVisible();
  });

  it('shows a loading line while the folder loads', async () => {
    server.use(http.get(`*${FOLDER_PATH}`, () => new Promise<Response>(() => undefined)));
    const user = userEvent.setup();
    renderRoutes(PATH);
    await user.click(await screen.findByRole('tab', { name: 'Documentos' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Carregando…');
  });

  it('does not request the folder until the tab is opened', async () => {
    const user = userEvent.setup();
    const tracked = trackRequests();
    renderRoutes(PATH);
    await screen.findByRole('tab', { name: 'Documentos' });
    expect(tracked.urls).not.toContain(FOLDER_PATH);
    await openFolder(user);
    tracked.stop();
    expect(tracked.urls).toContain(FOLDER_PATH);
  });
});

describe('Documentos tab: who sees it', () => {
  it.each([
    ['management', managementUser],
    ['an admin', adminUser],
    ['a guardian', guardianUser],
  ])('is shown to %s', async (_who, actor) => {
    mockSession(actor);
    renderRoutes(PATH);
    expect(await screen.findByRole('tab', { name: 'Documentos' })).toBeInTheDocument();
  });

  it('is not shown to a coach, and the folder is never requested', async () => {
    mockSession(coachUser);
    const tracked = trackRequests();
    renderRoutes(PATH);
    await screen.findByRole('heading', { level: 1, name: 'Maria Souza' });
    expect(screen.queryByRole('tab', { name: 'Documentos' })).not.toBeInTheDocument();
    tracked.stop();
    expect(tracked.urls).not.toContain(FOLDER_PATH);
  });

  it('is reachable by the family from /minha-area/:athleteId (the resubmission email link)', async () => {
    mockSession(derivedUser([maria]));
    mockAthletes([maria]);
    const user = userEvent.setup();
    renderRoutes(`/minha-area/${ATHLETE_ID}`);
    const list = await openFolder(user);
    expect(within(list).getByText('Documento de identidade do atleta')).toBeVisible();
  });
});

describe('Documentos tab: upload', () => {
  function mockUpload(
    answer: () => Response = () => HttpResponse.json(version(), { status: 201 }),
  ) {
    const uploads: { typeId: unknown; file: File | null; fields: string[] }[] = [];
    server.use(
      http.post(`*${FOLDER_PATH}`, async ({ request }) => {
        const form = await request.formData();
        const file = form.get('file');
        uploads.push({
          typeId: form.get('documentTypeId'),
          file: file instanceof File ? file : null,
          fields: [...form.keys()],
        });
        return answer();
      }),
    );
    return uploads;
  }

  function uploadInput() {
    return within(row('Documento de identidade do atleta')).getByLabelText(/Enviar arquivo/);
  }

  it('accepts PDF and images (the phone offers its camera) and shows the size limit as a hint', async () => {
    const user = userEvent.setup();
    renderRoutes(PATH);
    await openFolder(user);
    const input = uploadInput();
    expect(input).toHaveAttribute('accept', 'application/pdf,image/*');
    expect(input).toHaveAccessibleDescription(/10 MB/);
  });

  it('sends the type id and the file as multipart, then refreshes the folder', async () => {
    let sent = false;
    mockFolder(() =>
      folder([
        sent
          ? entry(identity, 'pending', version({ originalName: 'rg.pdf' }))
          : entry(identity, 'missing', null),
      ]),
    );
    const uploads = mockUpload(() => {
      sent = true;
      return HttpResponse.json(version(), { status: 201 });
    });
    const user = userEvent.setup();
    renderRoutes(PATH);
    await openFolder(user);

    await user.upload(uploadInput(), pdf('rg.pdf'));

    await waitFor(() => expect(uploads).toHaveLength(1));
    expect(uploads[0]?.typeId).toBe(TYPE.identity);
    expect(uploads[0]?.file?.name).toBe('rg.pdf');
    expect(uploads[0]?.fields.sort()).toEqual(['documentTypeId', 'file']);
    expect(
      await within(row('Documento de identidade do atleta')).findByText('Aguardando análise'),
    ).toBeVisible();
    expect(
      await inToasts().findByText('Documento enviado. Ele aguarda a análise da fundação.'),
    ).toBeVisible();
  });

  it('shows that the upload is in progress and blocks a second one on that row', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.post(`*${FOLDER_PATH}`, async () => {
        await gate;
        return HttpResponse.json(version(), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderRoutes(PATH);
    await openFolder(user);
    const input = uploadInput();
    await user.upload(input, pdf());
    expect(await screen.findByText('Enviando…')).toBeVisible();
    expect(input).toBeDisabled();
    release();
    await waitFor(() => expect(screen.queryByText('Enviando…')).not.toBeInTheDocument());
  });

  it('refuses a file over 10 MB before sending it', async () => {
    const uploads = mockUpload();
    const user = userEvent.setup();
    renderRoutes(PATH);
    await openFolder(user);
    await user.upload(uploadInput(), pdf('grande.pdf', 10 * 1024 * 1024 + 1));
    expect(await inToasts().findByRole('alert')).toHaveTextContent('O arquivo passa de 10 MB');
    expect(uploads).toHaveLength(0);
  });

  it.each([
    ['file_too_large', 400, 'O arquivo é grande demais (máximo 10 MB).'],
    ['file_type_not_allowed', 400, 'Envie um PDF ou uma imagem JPEG, PNG ou WEBP.'],
    ['invalid_document_type', 400, 'Este tipo de documento não se aplica ao atleta.'],
    ['rate_limited', 429, 'Muitos envios ao mesmo tempo. Tente de novo em instantes.'],
  ])('shows the API message for %s', async (code, status, message) => {
    mockUpload(() => HttpResponse.json(errorBody(code, message), { status }));
    const user = userEvent.setup();
    renderRoutes(PATH);
    await openFolder(user);
    await user.upload(uploadInput(), pdf());
    expect(await inToasts().findByRole('alert')).toHaveTextContent(message);
  });

  it('shows a generic message, never the raw code, for an unexpected failure', async () => {
    mockUpload(() => HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }));
    const user = userEvent.setup();
    renderRoutes(PATH);
    await openFolder(user);
    await user.upload(uploadInput(), pdf());
    const alert = await inToasts().findByRole('alert');
    expect(alert).toHaveTextContent('Não foi possível enviar o documento. Tente novamente.');
    expect(alert).not.toHaveTextContent('internal_error');
  });
});

describe('Documentos tab: leaving it while the upload is sent', () => {
  it('shows the new status when the tab is opened again after the answer', async () => {
    let sent = false;
    mockFolder(() =>
      folder([sent ? entry(identity, 'pending', version()) : entry(identity, 'missing', null)]),
    );
    const answer = deferred();
    server.use(
      http.post(`*${FOLDER_PATH}`, async () => {
        await answer.promise;
        sent = true;
        return HttpResponse.json(version(), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    const { queryClient } = renderRoutes(PATH);
    // Cached data stays fresh, so only the refresh after the write can replace it.
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity } });
    await openFolder(user);
    await user.upload(
      within(row('Documento de identidade do atleta')).getByLabelText(/Enviar arquivo/),
      pdf(),
    );
    await screen.findByText('Enviando…');
    await user.click(screen.getByRole('tab', { name: 'Dados' }));
    answer.release();
    await waitFor(() => expect(sent).toBe(true));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    await openFolder(user);

    expect(
      await within(row('Documento de identidade do atleta')).findByText('Aguardando análise'),
    ).toBeVisible();
  });
});
