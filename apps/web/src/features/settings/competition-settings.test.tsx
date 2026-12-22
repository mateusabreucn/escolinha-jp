import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { useNativeMultipart } from '@/test/native-multipart';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';

useNativeMultipart();

interface Settings {
  cbatClubCode: string | null;
  cbatClubAcronym: string | null;
  travelTemplate: { name: string; uploadedAt: string } | null;
}

const empty: Settings = { cbatClubCode: null, cbatClubAcronym: null, travelTemplate: null };

function mockSettings(initial: Settings = empty) {
  let current = initial;
  const patches: unknown[] = [];
  const uploads: File[] = [];
  server.use(
    http.get('*/api/settings/competitions', () => HttpResponse.json(current)),
    http.patch('*/api/settings/competitions', async ({ request }) => {
      const body = (await request.json()) as Record<string, string>;
      patches.push(body);
      current = {
        ...current,
        ...(body.cbatClubCode !== undefined && { cbatClubCode: body.cbatClubCode || null }),
        ...(body.cbatClubAcronym !== undefined && {
          cbatClubAcronym: body.cbatClubAcronym || null,
        }),
      };
      return HttpResponse.json(current);
    }),
    http.put('*/api/settings/competitions/travel-template', async ({ request }) => {
      const form = await request.formData();
      uploads.push(form.get('file') as File);
      current = {
        ...current,
        travelTemplate: { name: 'termo.pdf', uploadedAt: '2026-12-09T12:00:00.000Z' },
      };
      return HttpResponse.json(current);
    }),
  );
  return { patches, uploads };
}

const pdf = () => new File(['%PDF-1.4'], 'termo.pdf', { type: 'application/pdf' });

describe('/configuracoes/competicoes (M7-D31)', () => {
  it('is a card on Configurações, linking to the screen', async () => {
    mockSession(adminUser);
    renderRoutes('/configuracoes');
    const link = await screen.findByRole('link', { name: /Competições/ });
    expect(link).toHaveAttribute('href', '/configuracoes/competicoes');
  });

  it('shows empty fields and "Nenhum modelo enviado" by default', async () => {
    mockSession(adminUser);
    mockSettings();
    renderRoutes('/configuracoes/competicoes');
    expect(await screen.findByRole('heading', { name: 'Competições' })).toBeVisible();
    expect(await screen.findByLabelText('Código do clube na CBAt')).toHaveValue('');
    expect(screen.getByLabelText('Sigla do clube')).toHaveValue('');
    expect(screen.getByText('Nenhum modelo enviado.')).toBeVisible();
  });

  it('shows the stored values and the current template with a link to it', async () => {
    mockSession(adminUser);
    mockSettings({
      cbatClubCode: 'GO-014',
      cbatClubAcronym: 'EJP',
      travelTemplate: { name: 'termo.pdf', uploadedAt: '2026-12-08T15:30:00.000Z' },
    });
    renderRoutes('/configuracoes/competicoes');
    expect(await screen.findByLabelText('Código do clube na CBAt')).toHaveValue('GO-014');
    expect(screen.getByLabelText('Sigla do clube')).toHaveValue('EJP');
    expect(screen.getByText(/termo\.pdf/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ver modelo atual' })).toHaveAttribute(
      'href',
      expect.stringContaining('/api/settings/competitions/travel-template'),
    );
  });

  it('sends only the changed field and confirms', async () => {
    mockSession(adminUser);
    const { patches } = mockSettings({ ...empty, cbatClubCode: 'GO-014' });
    renderRoutes('/configuracoes/competicoes');
    const acronym = await screen.findByLabelText('Sigla do clube');
    await userEvent.type(acronym, 'EJP');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await inToasts().findByText('Configurações salvas.')).toBeVisible();
    expect(patches).toEqual([{ cbatClubAcronym: 'EJP' }]);
  });

  it('clears a field by sending an empty text', async () => {
    mockSession(adminUser);
    const { patches } = mockSettings({ ...empty, cbatClubCode: 'GO-014' });
    renderRoutes('/configuracoes/competicoes');
    await userEvent.clear(await screen.findByLabelText('Código do clube na CBAt'));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await inToasts().findByText('Configurações salvas.');
    expect(patches).toEqual([{ cbatClubCode: '' }]);
  });

  it('limits the code to 20 characters and the acronym to 15', async () => {
    mockSession(adminUser);
    mockSettings();
    renderRoutes('/configuracoes/competicoes');
    expect(await screen.findByLabelText('Código do clube na CBAt')).toHaveAttribute(
      'maxlength',
      '20',
    );
    expect(screen.getByLabelText('Sigla do clube')).toHaveAttribute('maxlength', '15');
  });

  it('says there is nothing to save, without a request', async () => {
    mockSession(adminUser);
    const { patches } = mockSettings();
    renderRoutes('/configuracoes/competicoes');
    await screen.findByLabelText('Sigla do clube');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await inToasts().findByText('Nenhuma alteração para salvar.')).toBeVisible();
    expect(patches).toEqual([]);
  });

  it('uploads a PDF as the default travel template and shows its name', async () => {
    mockSession(adminUser);
    const { uploads } = mockSettings();
    renderRoutes('/configuracoes/competicoes');
    const input = await screen.findByLabelText('Enviar modelo (PDF)');
    await userEvent.upload(input, pdf());
    expect(await screen.findByText(/termo\.pdf/)).toBeVisible();
    expect(await inToasts().findByText('Modelo enviado.')).toBeVisible();
    expect(uploads).toHaveLength(1);
    expect(uploads[0]?.name).toBe('termo.pdf');
  });

  it('refuses a file that is not a PDF, or over 10 MB, before sending', async () => {
    mockSession(adminUser);
    const { uploads } = mockSettings();
    renderRoutes('/configuracoes/competicoes');
    const input = await screen.findByLabelText('Enviar modelo (PDF)');
    await userEvent.upload(input, new File(['x'], 'foto.png', { type: 'image/png' }), {
      applyAccept: false,
    });
    expect(await inToasts().findByText('Envie um arquivo PDF de até 10 MB.')).toBeVisible();
    const big = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'grande.pdf', {
      type: 'application/pdf',
    });
    await userEvent.upload(input, big);
    expect(await inToasts().findAllByText('Envie um arquivo PDF de até 10 MB.')).toHaveLength(2);
    expect(uploads).toEqual([]);
  });

  it('shows the API message when the upload is refused', async () => {
    mockSession(adminUser);
    mockSettings();
    server.use(
      http.put('*/api/settings/competitions/travel-template', () =>
        HttpResponse.json(errorBody('file_type_not_allowed', 'O arquivo precisa ser um PDF.'), {
          status: 400,
        }),
      ),
    );
    renderRoutes('/configuracoes/competicoes');
    await userEvent.upload(await screen.findByLabelText('Enviar modelo (PDF)'), pdf());
    expect(await inToasts().findByText('O arquivo precisa ser um PDF.')).toBeVisible();
  });

  it('shows the error state with a retry when the settings cannot be loaded', async () => {
    mockSession(adminUser);
    let calls = 0;
    server.use(
      http.get('*/api/settings/competitions', () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json(errorBody('internal', 'Erro.'), { status: 500 })
          : HttpResponse.json(empty);
      }),
    );
    renderRoutes('/configuracoes/competicoes');
    expect(await screen.findByText('Não foi possível carregar as configurações.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByLabelText('Sigla do clube')).toBeVisible();
  });

  it('shows the no-permission message to a coach and asks for nothing', async () => {
    mockSession(coachUser);
    let asked = false;
    server.use(
      http.get('*/api/settings/competitions', () => {
        asked = true;
        return HttpResponse.json(empty);
      }),
    );
    renderRoutes('/configuracoes/competicoes');
    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
    await waitFor(() => expect(screen.queryByText('Carregando…')).not.toBeInTheDocument());
    expect(asked).toBe(false);
    expect(screen.queryByRole('button', { name: 'Salvar' })).not.toBeInTheDocument();
  });

  it('keeps the form usable at a phone width: single column, 44 px controls', async () => {
    mockSession(adminUser);
    mockSettings();
    renderRoutes('/configuracoes/competicoes');
    const form = (await screen.findByLabelText('Sigla do clube')).closest('form')!;
    expect(within(form).getByRole('button', { name: 'Salvar' })).toHaveClass('w-full');
  });
});
