import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { guardianUser, mockCatalogs, mockProfile } from '@/features/athletes/test-fixtures';
import { errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  JUSTIFICATION_ID,
  holdAnswer,
  justification,
  mockAttendanceMonth,
  mockJustifications,
  useFixedToday,
} from './justification-fixtures';

useFixedToday();

const AREA = `/minha-area/${ATHLETE_ID}?aba=frequencia`;

beforeEach(() => {
  mockSession(guardianUser);
  mockCatalogs();
  mockProfile();
  mockAttendanceMonth();
  server.use(
    http.get('*/api/athletes/:id/week', () =>
      HttpResponse.json({ week: '2026-W49', assignments: [] }),
    ),
  );
});

const list = () => screen.findByRole('list', { name: 'Justificativas do atleta' });
const item = async (period: string) =>
  within(await list()).findByRole('listitem', { name: period });

const ACCEPTED = justification({
  id: '0198c7a0-0000-7000-8000-00000000f002',
  fromDate: '2026-11-09',
  toDate: '2026-11-13',
  reason: 'Viagem da família.',
  status: 'accepted',
  decidedAt: '2026-11-10T12:00:00.000Z',
  decidedBy: { userId: 'user-coach', fullName: 'Caio Treinador' },
  decisionNote: 'Boa viagem!',
  file: { originalName: 'passagem.pdf', mimeType: 'application/pdf', sizeBytes: 2048 },
});
const REFUSED = justification({
  id: '0198c7a0-0000-7000-8000-00000000f003',
  fromDate: '2026-11-02',
  toDate: '2026-11-02',
  status: 'refused',
  decidedAt: '2026-11-03T12:00:00.000Z',
  decidedBy: { userId: 'user-coach', fullName: 'Caio Treinador' },
});

describe('the list of justifications', () => {
  it('shows period, status, reason, decision note and the attachment link', async () => {
    mockJustifications(() => [justification(), ACCEPTED, REFUSED]);
    renderRoutes(AREA);

    const pending = await item('02/12/2026');
    expect(pending).toHaveTextContent('Pendente');
    expect(pending).toHaveTextContent('Consulta médica de rotina.');

    const accepted = await item('09/11/2026 a 13/11/2026');
    expect(accepted).toHaveTextContent('Aceita');
    expect(accepted).toHaveTextContent('Caio Treinador');
    expect(accepted).toHaveTextContent('Boa viagem!');
    const link = within(accepted).getByRole('link', {
      name: 'Abrir passagem.pdf (abre em uma nova aba)',
    });
    expect(link).toHaveAttribute(
      'href',
      expect.stringMatching(
        /\/api\/attendance\/justifications\/0198c7a0-0000-7000-8000-00000000f002\/file$/,
      ),
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveClass('min-h-11');

    expect(await item('02/11/2026')).toHaveTextContent('Recusada');
    expect(within(await item('02/12/2026')).queryByRole('link')).not.toBeInTheDocument();
  });

  it('offers "Cancelar" only where the API says the viewer may cancel', async () => {
    mockJustifications(() => [justification({ canCancel: true }), ACCEPTED]);
    renderRoutes(AREA);

    expect(within(await item('02/12/2026')).getByRole('button', { name: /^Cancelar/ })).toHaveClass(
      'min-h-11',
    );
    expect(
      within(await item('09/11/2026 a 13/11/2026')).queryByRole('button'),
    ).not.toBeInTheDocument();
  });

  it('cancels after a confirmation that names the period, then reads the list again', async () => {
    let cancelled = false;
    mockJustifications(() => [
      justification(cancelled ? { status: 'cancelled', canCancel: false } : { canCancel: true }),
    ]);
    const deleted: string[] = [];
    server.use(
      http.delete('*/api/attendance/justifications/:id', ({ params }) => {
        deleted.push(String(params.id));
        cancelled = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { asked } = mockAttendanceMonth();
    const user = userEvent.setup();
    renderRoutes(AREA);
    await user.click(within(await item('02/12/2026')).getByRole('button', { name: /^Cancelar/ }));
    const dialog = screen.getByRole('alertdialog', {
      name: 'Cancelar a justificativa de 02/12/2026?',
    });
    await user.click(within(dialog).getByRole('button', { name: 'Voltar' }));
    expect(deleted).toEqual([]);

    await user.click(within(await item('02/12/2026')).getByRole('button', { name: /^Cancelar/ }));
    const monthReads = asked.length;
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Cancelar justificativa',
      }),
    );

    expect(await screen.findByText('Justificativa cancelada.')).toBeVisible();
    await waitFor(async () => expect(await item('02/12/2026')).toHaveTextContent('Cancelada'));
    expect(deleted).toEqual([JUSTIFICATION_ID]);
    expect(asked.length).toBeGreaterThan(monthReads);
  });

  it('says why a justification decided meanwhile cannot be cancelled and reads the list again', async () => {
    let decided = false;
    mockJustifications(() => [
      justification(decided ? { status: 'accepted' } : { canCancel: true }),
    ]);
    server.use(
      http.delete('*/api/attendance/justifications/:id', () => {
        decided = true;
        return HttpResponse.json(
          errorBody(
            'justification_decided',
            'Esta justificativa já foi avaliada e não pode mais ser cancelada.',
          ),
          { status: 409 },
        );
      }),
    );
    const user = userEvent.setup();
    renderRoutes(AREA);
    await user.click(within(await item('02/12/2026')).getByRole('button', { name: /^Cancelar/ }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Cancelar justificativa',
      }),
    );

    expect(
      await screen.findByText('Esta justificativa já foi avaliada e não pode mais ser cancelada.'),
    ).toBeVisible();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await waitFor(async () => expect(await item('02/12/2026')).toHaveTextContent('Aceita'));
  });

  it('keeps the confirmation open to try again when cancelling fails', async () => {
    mockJustifications(() => [justification({ canCancel: true })]);
    server.use(http.delete('*/api/attendance/justifications/:id', () => HttpResponse.error()));
    const user = userEvent.setup();
    renderRoutes(AREA);
    await user.click(within(await item('02/12/2026')).getByRole('button', { name: /^Cancelar/ }));
    const dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar justificativa' }));

    expect(
      await within(dialog).findByText(
        'Não foi possível cancelar a justificativa. Tente novamente.',
      ),
    ).toBeVisible();
  });

  it('has loading, empty and error states', async () => {
    server.use(
      http.get('*/api/athletes/:id/attendance/justifications', () =>
        HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    renderRoutes(AREA);

    expect(await screen.findByText('Não foi possível carregar as justificativas.')).toBeVisible();
    mockJustifications(() => []);
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Nenhuma justificativa enviada.')).toBeVisible();
  });

  it('shows a loading line while the list is read', async () => {
    server.use(
      http.get('*/api/athletes/:id/attendance/justifications', () => new Promise(() => {})),
    );
    renderRoutes(AREA);

    const section = await screen.findByRole('region', { name: 'Justificativas' });
    expect(within(section).getByText('Carregando…')).toBeVisible();
  });

  it('shows a denied state when only the list answers 404', async () => {
    server.use(
      http.get('*/api/athletes/:id/attendance/justifications', () =>
        HttpResponse.json(errorBody('athlete_not_found', 'Atleta não encontrado.'), {
          status: 404,
        }),
      ),
    );
    renderRoutes(AREA);

    const section = await screen.findByRole('region', { name: 'Justificativas' });
    expect(
      await within(section).findByText('Você não tem acesso às justificativas deste atleta.'),
    ).toBeVisible();
    expect(within(section).queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('a cancel confirmation closed before the API answered', () => {
  const OTHER = justification({
    id: '0198c7a0-0000-7000-8000-00000000f004',
    fromDate: '2026-12-04',
    toDate: '2026-12-04',
    canCancel: true,
  });

  /** Two pending ones of the viewer; every DELETE waits for `release()`. */
  function mockSlowCancel(answer?: () => Response) {
    const { held, release } = holdAnswer();
    const asked: string[] = [];
    let answered = false;
    const calls = mockJustifications(() => [
      justification(answered ? { status: 'cancelled' } : { canCancel: true }),
      OTHER,
    ]);
    server.use(
      http.delete('*/api/attendance/justifications/:id', async ({ params }) => {
        asked.push(String(params.id));
        await held;
        answered = true;
        return answer?.() ?? new HttpResponse(null, { status: 204 });
      }),
    );
    return { asked, release, calls };
  }

  const cancelButton = async (period: string) =>
    within(await item(period)).getByRole('button', { name: /^Cancelar/ });

  async function confirmAndLeave(
    user: ReturnType<typeof userEvent.setup>,
    asked: string[],
    leave: 'Voltar' | 'Escape' = 'Voltar',
  ) {
    await user.click(await cancelButton('02/12/2026'));
    const dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar justificativa' }));
    await waitFor(() => expect(asked).toHaveLength(1));
    if (leave === 'Escape') await user.keyboard('{Escape}');
    else await user.click(within(dialog).getByRole('button', { name: 'Voltar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  }

  const cancelled = () =>
    waitFor(() =>
      expect(screen.getByRole('listitem', { name: '02/12/2026' })).toHaveTextContent('Cancelada'),
    );

  it.each(['Voltar', 'Escape'] as const)(
    'closed with %s: the list and the month still show what the API did',
    async (leave) => {
      const { asked, release } = mockSlowCancel();
      const months = mockAttendanceMonth();
      const user = userEvent.setup();
      renderRoutes(AREA);
      await confirmAndLeave(user, asked, leave);
      const monthReads = months.asked.length;

      release();

      expect(await screen.findByText('Justificativa cancelada.')).toBeVisible();
      await cancelled();
      await waitFor(() => expect(months.asked.length).toBeGreaterThan(monthReads));
    },
  );

  it('says why an out-of-date cancel was refused and reads the list again', async () => {
    const message = 'Esta justificativa já foi avaliada e não pode mais ser cancelada.';
    const { asked, release, calls } = mockSlowCancel(() =>
      HttpResponse.json(errorBody('justification_decided', message), { status: 409 }),
    );
    const user = userEvent.setup();
    renderRoutes(AREA);
    await confirmAndLeave(user, asked);
    const before = calls.count;

    release();

    expect(await screen.findByText(message)).toBeVisible();
    await waitFor(() => expect(calls.count).toBeGreaterThan(before));
  });

  it('leaves the confirmation of another justification alone', async () => {
    const { asked, release } = mockSlowCancel();
    const user = userEvent.setup();
    renderRoutes(AREA);
    await confirmAndLeave(user, asked);
    await user.click(await cancelButton('04/12/2026'));

    release();

    expect(await screen.findByText('Justificativa cancelada.')).toBeInTheDocument();
    const other = screen.getByRole('alertdialog', {
      name: 'Cancelar a justificativa de 04/12/2026?',
    });
    expect(within(other).getByRole('button', { name: 'Cancelar justificativa' })).toBeEnabled();
    expect(asked).toEqual([JUSTIFICATION_ID]);
  });
});
