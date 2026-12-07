import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { guardianUser, mockCatalogs, mockProfile } from '@/features/athletes/test-fixtures';
import { errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { useNativeMultipart } from '@/test/native-multipart';
import { renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  holdAnswer,
  justification,
  mockAttendanceMonth,
  mockJustifications,
  useFixedToday,
} from './justification-fixtures';

useNativeMultipart();
useFixedToday();

const AREA = `/minha-area/${ATHLETE_ID}?aba=frequencia`;
const REASON = 'Cirurgia no joelho esquerdo';

beforeEach(() => {
  mockSession(guardianUser);
  mockCatalogs();
  mockProfile();
  mockAttendanceMonth();
  mockJustifications();
  server.use(
    http.get('*/api/athletes/:id/week', () =>
      HttpResponse.json({ week: '2026-W49', assignments: [] }),
    ),
  );
});

interface Sent {
  fields: Record<string, string>;
  file: { name: string; type: string; size: number } | null;
}

/** `POST …/justifications` answers with `answer()`; returns every body the panel sent. */
function mockSubmit(
  answer: () => Response = () => HttpResponse.json(justification(), { status: 201 }),
) {
  const sent: Sent[] = [];
  server.use(
    http.post('*/api/athletes/:id/attendance/justifications', async ({ request }) => {
      const form = await request.formData();
      const fields: Record<string, string> = {};
      let file: Sent['file'] = null;
      for (const [key, value] of form.entries()) {
        if (typeof value === 'string') fields[key] = value;
        else file = { name: value.name, type: value.type, size: value.size };
      }
      sent.push({ fields, file });
      return answer();
    }),
  );
  return sent;
}

const refusal = (status: number, code: string, message: string) => () =>
  HttpResponse.json(errorBody(code, message), { status });

async function openForm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Enviar justificativa' }));
  return screen.getByRole('dialog', { name: 'Enviar justificativa' });
}

/** A date input takes its value whole; typing it key by key depends on the browser's locale. */
function setDate(dialog: HTMLElement, label: string, value: string) {
  fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
}

const submit = (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) =>
  user.click(within(dialog).getByRole('button', { name: 'Enviar' }));

/** The dialog filled with a valid single day. */
async function fillValid(user: ReturnType<typeof userEvent.setup>, date = '2026-12-02') {
  const dialog = await openForm(user);
  setDate(dialog, 'Data', date);
  await user.type(within(dialog).getByLabelText('Motivo'), REASON);
  return dialog;
}

const pdf = (name = 'atestado.pdf', size = 1200, type = 'application/pdf') =>
  new File([new Uint8Array(size)], name, { type });

describe('Enviar justificativa: what is sent', () => {
  it('sends one date as a period of one day, with no file, and says it waits for acceptance', async () => {
    const sent = mockSubmit();
    const user = userEvent.setup();
    renderRoutes(AREA);
    const dialog = await fillValid(user);

    await submit(user, dialog);

    expect(
      await screen.findByText(
        'Justificativa enviada. Ela aguarda a aceitação de um(a) treinador(a) ou da gestão.',
      ),
    ).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sent).toEqual([
      { fields: { fromDate: '2026-12-02', toDate: '2026-12-02', reason: REASON }, file: null },
    ]);
  });

  it('sends a period with the attachment and says "aceita" when the answer is accepted', async () => {
    const sent = mockSubmit(() =>
      HttpResponse.json(justification({ status: 'accepted' }), { status: 201 }),
    );
    const user = userEvent.setup();
    renderRoutes(AREA);
    const dialog = await openForm(user);
    await user.click(within(dialog).getByRole('radio', { name: 'Um período' }));
    setDate(dialog, 'De', '2026-12-07');
    setDate(dialog, 'Até', '2026-12-11');
    await user.type(within(dialog).getByLabelText('Motivo'), `  ${REASON}  `);
    await user.upload(within(dialog).getByLabelText('Anexar arquivo (opcional)'), pdf());
    expect(within(dialog).getByText(/atestado\.pdf/)).toBeVisible();

    await submit(user, dialog);

    expect(await screen.findByText('Justificativa enviada e aceita.')).toBeVisible();
    expect(sent).toEqual([
      {
        fields: { fromDate: '2026-12-07', toDate: '2026-12-11', reason: REASON },
        file: { name: 'atestado.pdf', type: 'application/pdf', size: 1200 },
      },
    ]);
  });

  it('lets the chosen file be removed before sending', async () => {
    const sent = mockSubmit();
    const user = userEvent.setup();
    renderRoutes(AREA);
    const dialog = await fillValid(user);
    await user.upload(within(dialog).getByLabelText('Anexar arquivo (opcional)'), pdf());

    await user.click(within(dialog).getByRole('button', { name: 'Remover arquivo' }));
    await submit(user, dialog);

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.file).toBeNull();
  });

  it('reads the list and the month again after sending', async () => {
    mockSubmit();
    const { asked } = mockAttendanceMonth();
    const list = mockJustifications();
    const user = userEvent.setup();
    renderRoutes(AREA);
    const dialog = await fillValid(user);
    const before = { month: asked.length, list: list.count };

    await submit(user, dialog);

    await waitFor(() => expect(asked.length).toBeGreaterThan(before.month));
    await waitFor(() => expect(list.count).toBeGreaterThan(before.list));
  });
});

describe('Enviar justificativa closed while sending', () => {
  it('still reads the list again once the API has it, so nobody sends it twice', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let stored = false;
    let received = false;
    server.use(
      http.post('*/api/athletes/:id/attendance/justifications', async () => {
        received = true;
        await held;
        stored = true;
        return HttpResponse.json(justification(), { status: 201 });
      }),
    );
    mockJustifications(() => (stored ? [justification()] : []));
    const user = userEvent.setup();
    renderRoutes(AREA);
    const dialog = await fillValid(user);
    await submit(user, dialog);
    await waitFor(() => expect(received).toBe(true));

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    release();

    expect(await screen.findByRole('listitem', { name: '02/12/2026' })).toBeVisible();
  });
});

describe('Enviar justificativa closed while sending, and then refused', () => {
  /** Sends the form and leaves it while the upload is still out; `release()` answers it. */
  async function sendAndLeave(answer: () => Response) {
    const { held, release } = holdAnswer();
    let received = false;
    server.use(
      http.post('*/api/athletes/:id/attendance/justifications', async () => {
        received = true;
        await held;
        return answer();
      }),
    );
    const user = userEvent.setup();
    renderRoutes(AREA);
    const dialog = await fillValid(user);
    await submit(user, dialog);
    await waitFor(() => expect(received).toBe(true));
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    return { user, release };
  }

  it('shows the failure above the list', async () => {
    const { release } = await sendAndLeave(() =>
      HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
    );

    release();

    const alert = await screen.findByText(
      'A justificativa de 02/12/2026 não foi enviada. Tente novamente.',
    );
    expect(alert).toBeVisible();
    expect(alert).toHaveAttribute('role', 'alert');
    const list = screen.getByRole('heading', { name: 'Justificativas' });
    expect(alert.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText('boom')).not.toBeInTheDocument();
  });

  it('says why when the API explains the refusal', async () => {
    const message = 'A frequência de novembro de 2026 está fechada.';
    const { release } = await sendAndLeave(refusal(409, 'attendance_month_closed', message));

    release();

    expect(
      await screen.findByText(`A justificativa de 02/12/2026 não foi enviada. ${message}`),
    ).toBeVisible();
  });

  it('leaves a form opened again alone', async () => {
    const { user, release } = await sendAndLeave(refusal(500, 'internal_error', 'boom'));
    const again = await openForm(user);
    await user.type(within(again).getByLabelText('Motivo'), 'Outra consulta.');

    release();

    expect(
      await screen.findByText('A justificativa de 02/12/2026 não foi enviada. Tente novamente.'),
    ).toBeVisible();
    expect(screen.getByRole('dialog', { name: 'Enviar justificativa' })).toBeVisible();
    expect(within(again).getByLabelText('Motivo')).toHaveValue('Outra consulta.');
  });
});

describe('Enviar justificativa: field errors', () => {
  async function refused(
    fill: (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) => Promise<void>,
  ) {
    const sent = mockSubmit();
    const user = userEvent.setup();
    renderRoutes(AREA);
    const dialog = await openForm(user);
    await fill(user, dialog);
    await submit(user, dialog);
    return { sent, dialog };
  }

  it('asks for the date and the reason', async () => {
    const { sent, dialog } = await refused(async () => {});

    expect(within(dialog).getByLabelText('Data')).toHaveAccessibleDescription('Informe a data.');
    expect(within(dialog).getByLabelText('Motivo')).toHaveAccessibleDescription(
      /Escreva o motivo\./,
    );
    expect(within(dialog).getByLabelText('Data')).toBeInvalid();
    expect(sent).toHaveLength(0);
  });

  it('refuses a reason longer than 1000 characters', async () => {
    const { sent, dialog } = await refused(async (user, form) => {
      setDate(form, 'Data', '2026-12-02');
      await user.click(within(form).getByLabelText('Motivo'));
      await user.paste('a'.repeat(1001));
    });

    expect(within(dialog).getByLabelText('Motivo')).toHaveAccessibleDescription(
      /O motivo pode ter até 1000 caracteres\./,
    );
    expect(sent).toHaveLength(0);
  });

  it.each([
    ['2026-12-10', '2026-12-09', 'A data final não pode ser anterior à data inicial.'],
    ['2026-12-01', '2027-01-01', 'Uma justificativa cobre no máximo 31 dias.'],
    ['2027-02-01', '2027-02-04', 'A data final pode ser no máximo 60 dias depois de hoje.'],
  ])('refuses the period %s to %s before calling the API', async (from, to, message) => {
    const { sent, dialog } = await refused(async (user, form) => {
      await user.click(within(form).getByRole('radio', { name: 'Um período' }));
      setDate(form, 'De', from);
      setDate(form, 'Até', to);
      await user.type(within(form).getByLabelText('Motivo'), REASON);
    });

    expect(within(dialog).getByLabelText('Até')).toHaveAccessibleDescription(message);
    expect(sent).toHaveLength(0);
  });

  it('refuses a single date more than 60 days ahead', async () => {
    const { sent, dialog } = await refused(async (user, form) => {
      setDate(form, 'Data', '2027-02-04');
      await user.type(within(form).getByLabelText('Motivo'), REASON);
    });

    expect(within(dialog).getByLabelText('Data')).toHaveAccessibleDescription(
      'A data final pode ser no máximo 60 dias depois de hoje.',
    );
    expect(sent).toHaveLength(0);
  });

  it('accepts the 60th day ahead', async () => {
    const { sent } = await refused(async (user, form) => {
      setDate(form, 'Data', '2027-02-03');
      await user.type(within(form).getByLabelText('Motivo'), REASON);
    });

    await waitFor(() => expect(sent).toHaveLength(1));
  });

  it('lets the API judge a closed month (a reopened one takes it) and shows its refusal on the date', async () => {
    const message = 'A frequência de outubro de 2026 está fechada. Só a gestão pode reabrir o mês.';
    const sent = mockSubmit(refusal(409, 'attendance_month_closed', message));
    const user = userEvent.setup();
    renderRoutes(AREA);
    const dialog = await fillValid(user, '2026-10-05');

    await submit(user, dialog);

    await waitFor(() =>
      expect(within(dialog).getByLabelText('Data')).toHaveAccessibleDescription(message),
    );
    expect(sent).toHaveLength(1);
    // What was typed stays.
    expect(within(dialog).getByLabelText('Motivo')).toHaveValue(REASON);
  });

  it.each([
    ['invalid_justification_period', 'Uma justificativa cobre no máximo 31 dias.'],
    ['attendance_month_closed', 'A frequência de outubro de 2026 está fechada.'],
  ])('puts the API refusal %s under the end of a period', async (code, message) => {
    mockSubmit(refusal(code === 'attendance_month_closed' ? 409 : 400, code, message));
    const user = userEvent.setup();
    renderRoutes(AREA);
    const dialog = await openForm(user);
    await user.click(within(dialog).getByRole('radio', { name: 'Um período' }));
    setDate(dialog, 'De', '2026-12-01');
    setDate(dialog, 'Até', '2026-12-02');
    await user.type(within(dialog).getByLabelText('Motivo'), REASON);

    await submit(user, dialog);

    await waitFor(() =>
      expect(within(dialog).getByLabelText('Até')).toHaveAccessibleDescription(message),
    );
  });

  it.each([
    ['file_type_not_allowed', 'Envie um arquivo PDF, JPEG ou PNG.'],
    ['file_too_large', 'O arquivo passa de 10 MB.'],
  ])('puts the API refusal %s under the attachment', async (code, message) => {
    mockSubmit(refusal(400, code, message));
    const user = userEvent.setup();
    renderRoutes(AREA);
    const dialog = await fillValid(user);
    await user.upload(within(dialog).getByLabelText('Anexar arquivo (opcional)'), pdf());

    await submit(user, dialog);

    await waitFor(() =>
      expect(
        within(dialog).getByLabelText('Anexar arquivo (opcional)'),
      ).toHaveAccessibleDescription(new RegExp(message.replaceAll('.', '\\.'))),
    );
  });

  it('takes only PDF, JPEG or PNG up to 10 MB', async () => {
    const sent = mockSubmit();
    const user = userEvent.setup({ applyAccept: false });
    renderRoutes(AREA);
    const dialog = await fillValid(user);
    const input = within(dialog).getByLabelText('Anexar arquivo (opcional)');
    expect(input).toHaveAttribute('accept', 'application/pdf,image/jpeg,image/png');

    await user.upload(input, pdf('grande.pdf', 10 * 1024 * 1024 + 1));
    expect(input).toHaveAccessibleDescription(
      /O arquivo passa de 10 MB\. Escolha um arquivo menor\./,
    );

    await user.upload(input, pdf('foto.webp', 100, 'image/webp'));
    expect(input).toHaveAccessibleDescription(/Escolha um arquivo PDF, JPEG ou PNG\./);

    // Nobody believes a certificate went along when it was refused.
    await submit(user, dialog);
    expect(sent).toHaveLength(0);

    await user.click(within(dialog).getByRole('button', { name: 'Remover arquivo' }));
    await submit(user, dialog);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.file).toBeNull();
  });

  it('sends a file whose type the phone left empty', async () => {
    const sent = mockSubmit();
    const user = userEvent.setup({ applyAccept: false });
    renderRoutes(AREA);
    const dialog = await fillValid(user);
    const input = within(dialog).getByLabelText('Anexar arquivo (opcional)');

    await user.upload(input, pdf('atestado.pdf', 900, ''));

    expect(input).not.toHaveAccessibleDescription(/Escolha um arquivo PDF, JPEG ou PNG\./);
    await submit(user, dialog);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.file).toMatchObject({ name: 'atestado.pdf', size: 900 });
  });

  it.each([
    [
      'a server error',
      () => HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
    ],
    ['no network', () => HttpResponse.error()],
  ])('keeps what was typed and says so in pt-BR on %s', async (_name, answer) => {
    mockSubmit(answer);
    const user = userEvent.setup();
    renderRoutes(AREA);
    const dialog = await fillValid(user);

    await submit(user, dialog);

    expect(
      await within(dialog).findByText('Não foi possível enviar a justificativa. Tente novamente.'),
    ).toBeVisible();
    expect(within(dialog).queryByText('boom')).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText('Motivo')).toHaveValue(REASON);
  });

  it('denies in pt-BR when the API answers 404', async () => {
    mockSubmit(refusal(404, 'athlete_not_found', 'Atleta não encontrado.'));
    const user = userEvent.setup();
    renderRoutes(AREA);
    const dialog = await fillValid(user);

    await submit(user, dialog);

    expect(await within(dialog).findByText('Atleta não encontrado.')).toBeVisible();
  });
});

describe('a justification reason is health data', () => {
  it('never reaches the address, the browser storage or the console', async () => {
    const logged: unknown[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args));
    }
    mockSubmit(refusal(500, 'internal_error', 'boom'));
    const user = userEvent.setup();
    const { router } = renderRoutes(AREA);
    const dialog = await fillValid(user);
    await user.upload(
      within(dialog).getByLabelText('Anexar arquivo (opcional)'),
      pdf('cid-m23.pdf'),
    );
    await submit(user, dialog);
    await within(dialog).findByText('Não foi possível enviar a justificativa. Tente novamente.');

    const stored = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    const databases = await indexedDB.databases();
    for (const secret of [REASON, 'cid-m23']) {
      expect(router.state.location.search).not.toContain(secret);
      expect(stored).not.toContain(secret);
      expect(String(logged.map((entry) => JSON.stringify(entry)))).not.toContain(secret);
    }
    // The only database is the roll call's, and nothing about justifications goes in it.
    expect(databases.every((database) => !database.name?.includes('justification'))).toBe(true);
  });
});
