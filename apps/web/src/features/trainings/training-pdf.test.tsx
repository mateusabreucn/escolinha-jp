import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockSession } from '@/test/api-mocks';
import { deferred } from '@/test/deferred';
import { server } from '@/test/msw-server';
import { useNativeMultipart } from '@/test/native-multipart';
import { inToasts, renderRoutes } from '@/test/render-routes';
import { TRAINING_ID, errorBody, mockTraining, ownerUser, training } from './test-fixtures';

useNativeMultipart();

const PATH = `/treinos/${TRAINING_ID}`;
const TEN_MB = 10 * 1024 * 1024;

beforeEach(() => mockSession(ownerUser));

// `applyAccept: false`: the input says `application/pdf`, but a phone's file picker may still
// hand over anything, and the API is what judges the content.
const setup = () => userEvent.setup({ applyAccept: false });

function file(name = 'treino.pdf', size = 1200, type = 'application/pdf') {
  return new File([new Uint8Array(size)], name, { type });
}

function pdfTraining(overrides = {}) {
  return training({ mode: 'pdf', blocks: [], ...overrides });
}

/** `PUT /api/trainings/:id/pdf` answers with `answer`; the uploaded file names are recorded. */
function mockUpload(answer: () => Response | Promise<Response>) {
  const names: string[] = [];
  server.use(
    http.put('*/api/trainings/:id/pdf', async ({ request }) => {
      const form = await request.formData();
      const sent = form.get('file');
      if (sent instanceof File) names.push(sent.name);
      return await answer();
    }),
  );
  return names;
}

async function uploadInput() {
  return screen.findByLabelText(/^(Enviar|Trocar) PDF/);
}

describe('PDF mode of the editor', () => {
  it('shows the 10 MB limit as a hint linked to the upload input', async () => {
    mockTraining(pdfTraining());
    renderRoutes(PATH);

    const input = await uploadInput();
    expect(screen.getByText('PDF de até 10 MB.')).toBeVisible();
    expect(input).toHaveAccessibleDescription(/PDF de até 10 MB\./);
    expect(input).toHaveAttribute('accept', 'application/pdf');
    expect(screen.getByText('Este treino ainda não tem PDF.')).toBeVisible();
  });

  it('sends the chosen file and shows the saved PDF after the upload', async () => {
    const user = setup();
    const box = mockTraining(pdfTraining());
    const names = mockUpload(() => {
      box.training = pdfTraining({ pdf: { name: 'treino-semana.pdf', sizeBytes: 1200 } });
      return HttpResponse.json(box.training);
    });
    renderRoutes(PATH);

    await user.upload(await uploadInput(), file('treino-semana.pdf'));

    expect(await inToasts().findByRole('status')).toHaveTextContent('PDF enviado.');
    expect(names).toEqual(['treino-semana.pdf']);
    const link = await screen.findByRole('link', { name: /treino-semana\.pdf/ });
    expect(link).toHaveAttribute(
      'href',
      expect.stringMatching(new RegExp(`/api/trainings/${TRAINING_ID}/pdf$`)),
    );
    expect(await screen.findByLabelText('Trocar PDF')).toBeInTheDocument();
  });

  it('does not lose unsaved edits of the form when the PDF finishes uploading', async () => {
    const user = setup();
    const box = mockTraining(pdfTraining());
    mockUpload(() => {
      box.training = pdfTraining({ pdf: { name: 'a.pdf', sizeBytes: 10 } });
      return HttpResponse.json(box.training);
    });
    renderRoutes(PATH);

    const title = await screen.findByLabelText('Título');
    await user.clear(title);
    await user.type(title, 'Título novo ainda sem salvar');
    await user.upload(await uploadInput(), file('a.pdf'));

    await screen.findByRole('link', { name: /a\.pdf/ });
    expect(screen.getByLabelText('Título')).toHaveValue('Título novo ainda sem salvar');
  });

  it('checks the size on the phone and sends nothing for a file over 10 MB', async () => {
    const user = setup();
    mockTraining(pdfTraining());
    const names = mockUpload(() => HttpResponse.json(pdfTraining()));
    renderRoutes(PATH);

    await user.upload(await uploadInput(), file('grande.pdf', TEN_MB + 1));

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'O arquivo passa de 10 MB. Escolha um PDF menor.',
    );
    expect(names).toHaveLength(0);
  });

  it('accepts a file of exactly 10 MB', async () => {
    const user = setup();
    mockTraining(pdfTraining());
    const names = mockUpload(() => HttpResponse.json(pdfTraining()));
    renderRoutes(PATH);

    await user.upload(await uploadInput(), file('limite.pdf', TEN_MB));

    await waitFor(() => expect(names).toEqual(['limite.pdf']));
  });

  it('shows a pt-BR message for a 413 file_too_large, never the API text', async () => {
    const user = setup();
    mockTraining(pdfTraining());
    mockUpload(() =>
      HttpResponse.json(errorBody('file_too_large', 'raw english text'), { status: 413 }),
    );
    renderRoutes(PATH);

    await user.upload(await uploadInput(), file());

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'O arquivo passa de 10 MB. Escolha um PDF menor.',
    );
    expect(screen.queryByText('raw english text')).not.toBeInTheDocument();
  });

  it.each(['invalid_pdf', 'file_type_not_allowed'])(
    'shows a pt-BR message for a 400 %s (a file that is not a PDF)',
    async (code) => {
      const user = setup();
      mockTraining(pdfTraining());
      mockUpload(() => HttpResponse.json(errorBody(code, 'raw english text'), { status: 400 }));
      renderRoutes(PATH);

      await user.upload(await uploadInput(), file('foto.jpg', 500, 'image/jpeg'));

      expect(await inToasts().findByRole('alert')).toHaveTextContent(
        'Este arquivo não é um PDF. Escolha um arquivo PDF.',
      );
      expect(screen.queryByText('raw english text')).not.toBeInTheDocument();
    },
  );

  it('shows a pt-BR message for a 429 rate_limited', async () => {
    const user = setup();
    mockTraining(pdfTraining());
    mockUpload(() =>
      HttpResponse.json(errorBody('rate_limited', 'raw english text'), { status: 429 }),
    );
    renderRoutes(PATH);

    await user.upload(await uploadInput(), file());

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Muitos envios em pouco tempo. Aguarde um minuto e tente novamente.',
    );
    expect(screen.queryByText('raw english text')).not.toBeInTheDocument();
  });

  it('shows a pt-BR message for a 409 training_has_feedback and then the lock notice', async () => {
    const user = setup();
    const box = mockTraining(pdfTraining());
    mockUpload(() => {
      box.training = pdfTraining({ locked: true });
      return HttpResponse.json(errorBody('training_has_feedback', 'raw english text'), {
        status: 409,
      });
    });
    renderRoutes(PATH);

    await user.upload(await uploadInput(), file());

    expect(await screen.findByText(/já tem respostas/)).toBeVisible();
    expect(inToasts().getByRole('alert')).toHaveTextContent(
      'O treino recebeu respostas e o PDF não pode mais ser trocado.',
    );
    expect(screen.getByRole('button', { name: 'Duplicar para editar' })).toBeVisible();
    expect(screen.queryByText('raw english text')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^(Enviar|Trocar) PDF/)).not.toBeInTheDocument();
  });

  it('shows a generic message for any other failure and lets the user try again', async () => {
    const user = setup();
    mockTraining(pdfTraining());
    mockUpload(() => HttpResponse.json(errorBody('internal', 'raw'), { status: 500 }));
    renderRoutes(PATH);

    await user.upload(await uploadInput(), file());

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Não foi possível enviar o PDF. Tente novamente.',
    );
    mockUpload(() => HttpResponse.json(pdfTraining()));
    await user.upload(await uploadInput(), file());
    expect(await inToasts().findByText('PDF enviado.')).toBeVisible();
  });

  it('offers no upload on a locked training, but still opens the saved PDF', async () => {
    mockTraining(pdfTraining({ locked: true, pdf: { name: 'treino.pdf', sizeBytes: 1200 } }));
    renderRoutes(PATH);

    expect(await screen.findByRole('link', { name: /treino\.pdf/ })).toBeVisible();
    expect(screen.queryByLabelText(/^(Enviar|Trocar) PDF/)).not.toBeInTheDocument();
  });
});

describe('PDF upload while the mode is not saved (DEV-182)', () => {
  const ASK = 'Salve o treino antes de enviar o PDF.';
  const upload = () => screen.queryByLabelText(/^(Enviar|Trocar) PDF/);

  it('asks to save the training first', async () => {
    const user = setup();
    mockTraining(training());
    renderRoutes(PATH);

    await user.click(await screen.findByRole('radio', { name: 'PDF' }));

    expect(screen.getByText(ASK)).toBeVisible();
    expect(upload()).not.toBeInTheDocument();
  });

  it('offers the upload once the PDF mode is saved', async () => {
    const user = setup();
    const box = mockTraining(training());
    server.use(
      http.patch('*/api/trainings/:id', () => HttpResponse.json(box.training)),
      http.put('*/api/trainings/:id/content', () => {
        box.training = pdfTraining();
        return HttpResponse.json(box.training);
      }),
    );
    renderRoutes(PATH);
    await user.click(await screen.findByRole('radio', { name: 'PDF' }));

    await user.click(screen.getByRole('button', { name: 'Salvar treino' }));

    expect(await screen.findByLabelText('Enviar PDF')).toBeInTheDocument();
    expect(screen.queryByText(ASK)).not.toBeInTheDocument();
  });

  it('offers the upload at once when the saved mode is already PDF', async () => {
    mockTraining(pdfTraining());
    renderRoutes(PATH);

    expect(await uploadInput()).toBeInTheDocument();
    expect(screen.queryByText(ASK)).not.toBeInTheDocument();
  });
});

describe('PDF mode left while the upload is sent', () => {
  /** Starts an upload whose answer is held, then switches the editor to the blocks mode. */
  async function uploadThenLeave(answer: () => Response) {
    const user = setup();
    const held = deferred();
    mockUpload(async () => {
      await held.promise;
      return answer();
    });
    renderRoutes(PATH);
    await user.upload(await uploadInput(), file('treino-semana.pdf'));
    await screen.findByText('Enviando…');
    await user.click(screen.getByRole('radio', { name: 'Montado no sistema' }));
    expect(screen.queryByLabelText(/^(Enviar|Trocar) PDF/)).not.toBeInTheDocument();
    return { user, release: held.release };
  }

  it('shows the saved PDF when the mode is switched back after the answer', async () => {
    const box = mockTraining(pdfTraining());
    const { user, release } = await uploadThenLeave(() => {
      box.training = pdfTraining({ pdf: { name: 'treino-semana.pdf', sizeBytes: 1200 } });
      return HttpResponse.json(box.training);
    });
    release();
    await waitFor(() => expect(box.training.pdf).not.toBeNull());
    await user.click(screen.getByRole('radio', { name: 'PDF' }));

    expect(await screen.findByRole('link', { name: /treino-semana\.pdf/ })).toBeVisible();
  });

  it('shows the lock notice when the answer said the training already has feedback', async () => {
    const box = mockTraining(pdfTraining());
    const { release } = await uploadThenLeave(() => {
      box.training = pdfTraining({ locked: true });
      return HttpResponse.json(errorBody('training_has_feedback', 'x'), { status: 409 });
    });
    release();

    expect(await screen.findByText(/já tem respostas/)).toBeVisible();
  });
});
