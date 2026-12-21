import {
  getApiAthletesOptions,
  getApiDocumentsReviewQueueOptions,
  type EnrollmentDetail,
} from '@escolinha/api-client';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { deferred } from '@/test/deferred';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import {
  detail,
  managementUser,
  mockDetail,
  mockModalities,
  mockPreview,
  preview,
} from './test-fixtures';

beforeEach(() => {
  mockSession(managementUser);
  mockModalities();
  mockDetail();
});

/** Records the JSON bodies of every request to `method` `path`, and answers with `answer`. */
function mockWrite(
  method: 'post' | 'patch',
  path: string,
  answer: () => Response | Promise<Response> = () => HttpResponse.json(detail()),
) {
  const bodies: unknown[] = [];
  server.use(
    http[method](path, async ({ request }) => {
      const text = await request.text();
      bodies.push(text ? (JSON.parse(text) as unknown) : null);
      return await answer();
    }),
  );
  return bodies;
}

function renderDetail() {
  return renderRoutes('/inscricoes/enr-1');
}

describe('Enrollment detail', () => {
  it('shows every section of the form read-only, with modality names from the catalog', async () => {
    renderDetail();

    expect(await screen.findByRole('heading', { level: 1, name: /INS-2026-0001/ })).toBeVisible();
    expect(screen.getByText('Pendente')).toBeInTheDocument();
    for (const title of [
      'Atleta',
      'Endereço',
      'Escola',
      'Saúde',
      'Responsáveis',
      'Modalidades e tamanhos',
      'Socioeconômico',
      'Consentimentos',
      'Arquivos enviados',
    ]) {
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    }
    expect(screen.getByText('Maria Souza')).toBeInTheDocument();
    expect(screen.getByText('100 m, Salto em distância')).toBeInTheDocument();
    expect(screen.queryByLabelText('Nome completo')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Alterar/ })).not.toBeInTheDocument();
  });

  it('opens each submitted file in a new tab through the enrollment files route', async () => {
    renderDetail();

    const link = await screen.findByRole('link', { name: /rg-maria\.pdf/ });
    expect(link.getAttribute('href')).toMatch(/\/api\/enrollments\/enr-1\/files\/file-1$/);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText(/Documento de identidade do atleta/)).toBeInTheDocument();
  });

  it('says so when the family sent no files', async () => {
    mockDetail(detail({ files: [] }));
    renderDetail();
    expect(await screen.findByText('Nenhum arquivo enviado.')).toBeInTheDocument();
  });

  it('shows a loading state, then an error with a retry button', async () => {
    const user = userEvent.setup();
    let fail = true;
    server.use(
      http.get('*/api/enrollments/:id', () =>
        fail
          ? HttpResponse.json(errorBody('internal_error', 'x'), { status: 500 })
          : HttpResponse.json(detail()),
      ),
    );
    renderDetail();
    expect(await screen.findByRole('status')).toHaveTextContent('Carregando…');
    expect(await screen.findByText('Não foi possível carregar a inscrição.')).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('heading', { level: 1, name: /INS-2026-0001/ })).toBeVisible();
  });

  it('says the enrollment was not found on a 404', async () => {
    server.use(
      http.get('*/api/enrollments/:id', () =>
        HttpResponse.json(errorBody('not_found', 'Inscrição não encontrada.'), { status: 404 }),
      ),
    );
    renderDetail();
    expect(await screen.findByText('Inscrição não encontrada.')).toBeInTheDocument();
  });

  it('shows the no-permission state to a coach', async () => {
    mockSession(coachUser);
    renderDetail();
    expect(
      await screen.findByText('Você não tem permissão para ver esta página.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
  });

  describe('closed enrollments', () => {
    it('offers no action on an approved enrollment', async () => {
      mockDetail(detail({ status: 'approved' }));
      renderDetail();
      await screen.findByRole('heading', { level: 1, name: /INS-2026-0001/ });
      expect(screen.getByText('Aprovada')).toBeInTheDocument();
      for (const name of ['Editar', 'Iniciar análise', 'Aprovar', 'Recusar']) {
        expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
      }
    });

    it('shows the reason of a rejected enrollment and no action', async () => {
      mockDetail(detail({ status: 'rejected', rejectionReason: 'CPF do atleta não confere.' }));
      renderDetail();
      expect(await screen.findByText('CPF do atleta não confere.')).toBeInTheDocument();
      expect(screen.getByText('Recusada')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
    });
  });

  describe('start of the review', () => {
    it('moves a pending enrollment to "Em análise" and drops the button', async () => {
      const user = userEvent.setup();
      let current: EnrollmentDetail = detail();
      server.use(http.get('*/api/enrollments/:id', () => HttpResponse.json(current)));
      mockWrite('post', '*/api/enrollments/:id/start-review', () => {
        current = detail({ status: 'in_review' });
        return HttpResponse.json(current);
      });
      renderDetail();

      await user.click(await screen.findByRole('button', { name: 'Iniciar análise' }));

      expect(await screen.findByText('Em análise')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Iniciar análise' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Aprovar' })).toBeInTheDocument();
    });

    it('does not offer "Iniciar análise" when it is already in review', async () => {
      mockDetail(detail({ status: 'in_review' }));
      renderDetail();
      await screen.findByRole('button', { name: 'Aprovar' });
      expect(screen.queryByRole('button', { name: 'Iniciar análise' })).not.toBeInTheDocument();
    });

    it('shows the API message when the status already changed', async () => {
      const user = userEvent.setup();
      mockWrite('post', '*/api/enrollments/:id/start-review', () =>
        HttpResponse.json(
          errorBody('invalid_status', 'Esta inscrição não está mais aguardando análise.'),
          { status: 409 },
        ),
      );
      renderDetail();
      await user.click(await screen.findByRole('button', { name: 'Iniciar análise' }));
      expect(
        await inToasts().findByText('Esta inscrição não está mais aguardando análise.'),
      ).toBeInTheDocument();
    });
  });

  describe('edit', () => {
    it('reuses the form sections, prefilled, and saves the snapshot', async () => {
      const user = userEvent.setup();
      const bodies = mockWrite('patch', '*/api/enrollments/:id');
      renderDetail();

      await user.click(await screen.findByRole('button', { name: 'Editar' }));

      const name = screen.getByLabelText('Nome completo');
      expect(name).toHaveValue('Maria Souza');
      expect(screen.getByLabelText('CPF')).toHaveValue('529.982.247-25');
      fireEvent.change(name, { target: { value: 'Maria de Souza' } });
      await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

      await waitFor(() => expect(bodies).toHaveLength(1));
      const sent = bodies[0] as {
        athlete: { fullName: string; cpf: string };
        guardians: { fullName: string }[];
        modalityIds: string[];
        agreementAccepted: boolean;
      };
      expect(sent.athlete.fullName).toBe('Maria de Souza');
      expect(sent.athlete.cpf).toBe('52998224725');
      expect(sent.guardians[0]?.fullName).toBe('Joana Souza');
      expect(sent.modalityIds).toHaveLength(2);
      expect(sent.agreementAccepted).toBe(true);
      expect(await screen.findByRole('button', { name: 'Editar' })).toBeInTheDocument();
      expect(screen.queryByLabelText('Nome completo')).not.toBeInTheDocument();
    });

    it('shows the validation error under the field and sends nothing', async () => {
      const user = userEvent.setup();
      const bodies = mockWrite('patch', '*/api/enrollments/:id');
      renderDetail();
      await user.click(await screen.findByRole('button', { name: 'Editar' }));

      fireEvent.change(screen.getByLabelText('CPF'), { target: { value: '111.111.111-11' } });
      await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

      expect(await screen.findByText('CPF inválido. Confira os números.')).toBeInTheDocument();
      expect(bodies).toHaveLength(0);
    });

    it('keeps what was typed and shows the API message when the enrollment is no longer open', async () => {
      const user = userEvent.setup();
      mockWrite('patch', '*/api/enrollments/:id', () =>
        HttpResponse.json(
          errorBody(
            'invalid_status',
            'Esta inscrição já foi decidida e não pode mais ser alterada.',
          ),
          { status: 409 },
        ),
      );
      renderDetail();
      await user.click(await screen.findByRole('button', { name: 'Editar' }));
      fireEvent.change(screen.getByLabelText('Nome completo'), { target: { value: 'Maria X' } });
      await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

      expect(
        await inToasts().findByText('Esta inscrição já foi decidida e não pode mais ser alterada.'),
      ).toBeInTheDocument();
      expect(screen.getByLabelText('Nome completo')).toHaveValue('Maria X');
    });

    it('cancels without saving', async () => {
      const user = userEvent.setup();
      const bodies = mockWrite('patch', '*/api/enrollments/:id');
      renderDetail();
      await user.click(await screen.findByRole('button', { name: 'Editar' }));
      await user.click(screen.getByRole('button', { name: 'Cancelar' }));

      expect(screen.queryByLabelText('Nome completo')).not.toBeInTheDocument();
      expect(bodies).toHaveLength(0);
    });
  });

  describe('reject', () => {
    it('asks for the reason and does not send without it', async () => {
      const user = userEvent.setup();
      const bodies = mockWrite('post', '*/api/enrollments/:id/reject');
      renderDetail();

      await user.click(await screen.findByRole('button', { name: 'Recusar' }));
      const dialog = await screen.findByRole('alertdialog', { name: 'Recusar inscrição?' });
      await user.click(within(dialog).getByRole('button', { name: 'Recusar inscrição' }));

      expect(await within(dialog).findByText('Informe o motivo da recusa.')).toBeInTheDocument();
      expect(bodies).toHaveLength(0);
    });

    it('sends the reason and shows the enrollment as rejected', async () => {
      const user = userEvent.setup();
      let current: EnrollmentDetail = detail();
      server.use(http.get('*/api/enrollments/:id', () => HttpResponse.json(current)));
      const bodies = mockWrite('post', '*/api/enrollments/:id/reject', () => {
        current = detail({ status: 'rejected', rejectionReason: 'Inscrição repetida.' });
        return HttpResponse.json(current);
      });
      renderDetail();

      await user.click(await screen.findByRole('button', { name: 'Recusar' }));
      const dialog = await screen.findByRole('alertdialog');
      await user.type(within(dialog).getByLabelText('Motivo da recusa'), '  Inscrição repetida.  ');
      await user.click(within(dialog).getByRole('button', { name: 'Recusar inscrição' }));

      await waitFor(() => expect(bodies).toEqual([{ reason: 'Inscrição repetida.' }]));
      expect(await screen.findByText('Recusada')).toBeInTheDocument();
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
    });

    it('shows the API message and keeps the reason on a refusal', async () => {
      const user = userEvent.setup();
      mockWrite('post', '*/api/enrollments/:id/reject', () =>
        HttpResponse.json(
          errorBody(
            'invalid_status',
            'Esta inscrição já foi decidida e não pode mais ser alterada.',
          ),
          { status: 409 },
        ),
      );
      renderDetail();
      await user.click(await screen.findByRole('button', { name: 'Recusar' }));
      const dialog = await screen.findByRole('alertdialog');
      await user.type(within(dialog).getByLabelText('Motivo da recusa'), 'Motivo');
      await user.click(within(dialog).getByRole('button', { name: 'Recusar inscrição' }));

      expect(
        await within(dialog).findByText(
          'Esta inscrição já foi decidida e não pode mais ser alterada.',
        ),
      ).toBeInTheDocument();
      expect(within(dialog).getByLabelText('Motivo da recusa')).toHaveValue('Motivo');
    });
  });

  describe('approval preview', () => {
    async function openPreview() {
      const user = userEvent.setup();
      renderDetail();
      await user.click(await screen.findByRole('button', { name: 'Aprovar' }));
      const dialog = await screen.findByRole('dialog', { name: 'Aprovar inscrição' });
      return { user, dialog };
    }

    it('shows a new person and a matched person with the field differences', async () => {
      mockPreview(
        preview({
          athlete: {
            ...preview().athlete,
            match: 'existing',
            personId: 'person-9',
            differences: [
              { field: 'phone', formValue: '64999990000', storedValue: '64911112222' },
              { field: 'birthDate', formValue: '2000-05-10', storedValue: null },
            ],
          },
        }),
      );
      const { dialog } = await openPreview();

      const athlete = await within(dialog).findByRole('group', { name: 'Atleta: Maria Souza' });
      expect(within(athlete).getByText('Pessoa já cadastrada')).toBeInTheDocument();
      expect(within(athlete).getByText('Telefone')).toBeInTheDocument();
      expect(within(athlete).getByText(/\(64\) 99999-0000/)).toBeInTheDocument();
      expect(within(athlete).getByText(/\(64\) 91111-2222/)).toBeInTheDocument();
      expect(within(athlete).getByText('Data de nascimento')).toBeInTheDocument();
      expect(within(athlete).getByText(/10\/05\/2000/)).toBeInTheDocument();
      expect(within(athlete).getByText(/Não informado/)).toBeInTheDocument();
      expect(
        within(athlete).getByText(/Os dados cadastrados não serão alterados/),
      ).toBeInTheDocument();

      const guardian = within(dialog).getByRole('group', { name: 'Responsável: Joana Souza' });
      expect(within(guardian).getByText('Nova pessoa')).toBeInTheDocument();
      expect(within(guardian).getByText('Responsável principal')).toBeInTheDocument();
      expect(within(dialog).getByText('100 m')).toBeInTheDocument();
      expect(within(dialog).getByText(/Documento de identidade do atleta/)).toBeInTheDocument();
    });

    it.each([
      ['will_invite', 'maria@example.com', /Enviaremos um convite para maria@example\.com/],
      ['has_login', null, /Já tem acesso ao sistema/],
      ['no_email', null, /Sem e-mail informado: não enviaremos convite/],
    ] as const)('explains the login outcome %s', async (outcome, email, text) => {
      mockPreview(preview({ athlete: { ...preview().athlete, login: { outcome, email } } }));
      const { dialog } = await openPreview();
      const athlete = await within(dialog).findByRole('group', { name: 'Atleta: Maria Souza' });
      expect(within(athlete).getByText(text)).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Confirmar aprovação' })).toBeEnabled();
    });

    it('points the athlete’s email_unverified to the invite on the profile', async () => {
      mockPreview(
        preview({
          athlete: {
            ...preview().athlete,
            match: 'existing',
            login: { outcome: 'email_unverified', email: 'outro@example.com' },
          },
        }),
      );
      const { dialog } = await openPreview();

      const athlete = await within(dialog).findByRole('group', { name: 'Atleta: Maria Souza' });
      expect(
        within(athlete).getByText(
          'E-mail diferente do cadastro: não enviaremos convite. Depois da aprovação, use "Enviar convite" no perfil do atleta.',
        ),
      ).toBeInTheDocument();
      expect(within(athlete).queryByText(/aba Responsáveis/)).not.toBeInTheDocument();
    });

    it('explains email_unverified next to the person, without an error and without blocking', async () => {
      mockPreview(
        preview({
          guardians: [
            {
              ...preview().guardians[0]!,
              match: 'existing',
              personId: 'person-7',
              login: { outcome: 'email_unverified', email: 'outro@example.com' },
            },
          ],
        }),
      );
      const { dialog } = await openPreview();

      const guardian = await within(dialog).findByRole('group', {
        name: 'Responsável: Joana Souza',
      });
      const note = within(guardian).getByText(
        'E-mail diferente do cadastro: não enviaremos convite. Convide depois, na aba Responsáveis.',
      );
      expect(note).toBeInTheDocument();
      expect(note.closest('[role="alert"]')).toBeNull();
      // Calm information, not an error: no danger colour, and the info icon instead of the warning.
      const paragraph = note.closest('p');
      expect(paragraph).not.toHaveClass('text-danger');
      expect(paragraph?.querySelector('svg')).toHaveClass('lucide-info');
      expect(paragraph?.querySelector('svg')).not.toHaveClass('lucide-triangle-alert');
      expect(within(dialog).queryByText('Antes de aprovar')).not.toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Confirmar aprovação' })).toBeEnabled();
    });

    it.each([
      [
        'already_athlete',
        'Este CPF já pertence a um atleta cadastrado.',
        /Confira se a inscrição é repetida e recuse/,
      ],
      [
        'minor_without_guardian',
        'O atleta é menor de 18 anos e precisa de um responsável.',
        /toque em Editar e informe um responsável/,
      ],
      [
        'email_conflict',
        'Este e-mail já é usado por outra pessoa.',
        /toque em Editar e corrija o e-mail/,
      ],
    ] as const)(
      'shows the blocking problem %s with what to do, and disables the confirm button',
      async (code, message, todo) => {
        mockPreview(
          preview({
            blockingProblems: [
              {
                code,
                message,
                subject: code === 'email_conflict' ? 'guardian' : 'athlete',
                guardianIndex: code === 'email_conflict' ? 0 : null,
              },
            ],
          }),
        );
        const { dialog } = await openPreview();

        expect(await within(dialog).findByText('Antes de aprovar')).toBeInTheDocument();
        expect(within(dialog).getByText(message)).toBeInTheDocument();
        expect(within(dialog).getByText(todo)).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'Confirmar aprovação' })).toBeDisabled();
      },
    );

    it('shows a matched person together with a conflict and keeps the confirm button disabled', async () => {
      mockPreview(
        preview({
          athlete: {
            ...preview().athlete,
            match: 'existing',
            personId: 'person-9',
            login: { outcome: 'email_conflict', email: 'maria@example.com' },
          },
          blockingProblems: [
            {
              code: 'email_conflict',
              message: 'Este e-mail já é usado por outra pessoa.',
              subject: 'athlete',
              guardianIndex: null,
            },
          ],
        }),
      );
      const { dialog } = await openPreview();
      const athlete = await within(dialog).findByRole('group', { name: 'Atleta: Maria Souza' });
      expect(within(athlete).getByText('Pessoa já cadastrada')).toBeInTheDocument();
      expect(within(athlete).getByText(/outra pessoa já usa este e-mail/i)).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Confirmar aprovação' })).toBeDisabled();
    });

    it('keeps the link to the athlete profile after a reload, from the stored athlete id', async () => {
      mockDetail(detail({ status: 'approved', athleteId: 'athlete-1' }));
      renderDetail();

      const link = await screen.findByRole('link', { name: 'Abrir perfil do atleta' });
      expect(link).toHaveAttribute('href', '/atletas/athlete-1');
    });

    it('does not offer the profile link while the enrollment has no athlete', async () => {
      mockDetail(detail({ status: 'rejected', athleteId: null }));
      renderDetail();

      await screen.findByRole('heading', { level: 1, name: /INS-2026-0001/ });
      expect(
        screen.queryByRole('link', { name: 'Abrir perfil do atleta' }),
      ).not.toBeInTheDocument();
    });

    it('approves and links to the new athlete profile', async () => {
      mockPreview();
      const approved = detail({ status: 'approved' });
      const bodies = mockWrite('post', '*/api/enrollments/:id/approve', () =>
        HttpResponse.json({ athleteId: 'athlete-1', registrationNumber: 7, enrollment: approved }),
      );
      const { user, dialog } = await openPreview();

      await user.click(await within(dialog).findByRole('button', { name: 'Confirmar aprovação' }));

      const link = await screen.findByRole('link', { name: 'Abrir perfil do atleta' });
      expect(link).toHaveAttribute('href', '/atletas/athlete-1');
      expect(screen.getByText(/Inscrição aprovada/)).toBeInTheDocument();
      expect(screen.getByText(/#007/)).toBeInTheDocument();
      expect(bodies).toHaveLength(1);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('marks the cached athletes and documents queries stale after approving', async () => {
      mockPreview();
      mockWrite('post', '*/api/enrollments/:id/approve', () =>
        HttpResponse.json({
          athleteId: 'athlete-1',
          registrationNumber: 7,
          enrollment: detail({ status: 'approved' }),
        }),
      );
      const user = userEvent.setup();
      const { queryClient } = renderDetail();
      const athletesKey = getApiAthletesOptions().queryKey;
      const queueKey = getApiDocumentsReviewQueueOptions().queryKey;
      queryClient.setQueryData(athletesKey, {
        view: 'full',
        athletes: [],
        page: 1,
        pageSize: 25,
        total: 0,
      });
      queryClient.setQueryData(queueKey, { documents: [], page: 1, pageSize: 25, total: 0 });
      await user.click(await screen.findByRole('button', { name: 'Aprovar' }));
      const dialog = await screen.findByRole('dialog', { name: 'Aprovar inscrição' });

      await user.click(await within(dialog).findByRole('button', { name: 'Confirmar aprovação' }));
      await screen.findByRole('link', { name: 'Abrir perfil do atleta' });

      expect(queryClient.getQueryState(athletesKey)?.isInvalidated).toBe(true);
      expect(queryClient.getQueryState(queueKey)?.isInvalidated).toBe(true);
    });

    it('cannot be closed while it is approving', async () => {
      mockPreview();
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      server.use(
        http.post('*/api/enrollments/:id/approve', async () => {
          await gate;
          return HttpResponse.json({
            athleteId: 'athlete-1',
            registrationNumber: 7,
            enrollment: detail({ status: 'approved' }),
          });
        }),
      );
      const { user, dialog } = await openPreview();

      await user.click(await within(dialog).findByRole('button', { name: 'Confirmar aprovação' }));
      expect(await within(dialog).findByRole('button', { name: 'Aprovando…' })).toBeDisabled();
      expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toBeDisabled();
      await user.keyboard('{Escape}');
      expect(screen.getByRole('dialog', { name: 'Aprovar inscrição' })).toBeInTheDocument();

      release();
      expect(await screen.findByRole('link', { name: 'Abrir perfil do atleta' })).toBeVisible();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it.each([
      ['invalid_status', 'Esta inscrição não está mais aguardando análise.'],
      ['already_athlete', 'Este CPF já pertence a um atleta cadastrado.'],
      ['email_conflict', 'Este e-mail já é usado por outra pessoa.'],
      ['minor_without_guardian', 'O atleta é menor de 18 anos e precisa de um responsável.'],
    ])('shows the API message of the refusal %s in the dialog', async (code, message) => {
      mockPreview();
      mockWrite('post', '*/api/enrollments/:id/approve', () =>
        HttpResponse.json(errorBody(code, message), { status: 409 }),
      );
      const { user, dialog } = await openPreview();
      await user.click(await within(dialog).findByRole('button', { name: 'Confirmar aprovação' }));

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
      expect(
        screen.queryByRole('link', { name: 'Abrir perfil do atleta' }),
      ).not.toBeInTheDocument();
    });

    it('shows a loading state and an error with a retry when the preview fails', async () => {
      let fail = true;
      server.use(
        http.get('*/api/enrollments/:id/approval-preview', () =>
          fail
            ? HttpResponse.json(errorBody('internal_error', 'x'), { status: 500 })
            : HttpResponse.json(preview()),
        ),
      );
      const { user, dialog } = await openPreview();
      expect(
        await within(dialog).findByText('Não foi possível carregar a prévia da aprovação.'),
      ).toBeInTheDocument();
      expect(
        within(dialog).queryByRole('button', { name: 'Confirmar aprovação' }),
      ).not.toBeInTheDocument();
      fail = false;
      await user.click(within(dialog).getByRole('button', { name: 'Tentar novamente' }));
      expect(
        await within(dialog).findByRole('button', { name: 'Confirmar aprovação' }),
      ).toBeEnabled();
    });
  });
});

describe('leaving a control while it saves', () => {
  /** The enrollment reads as `after` once the write was answered, which `answer` holds back. */
  function holdWrite(method: 'post' | 'patch', path: string, after: EnrollmentDetail) {
    let current: EnrollmentDetail = detail();
    server.use(http.get('*/api/enrollments/:id', () => HttpResponse.json(current)));
    const answer = deferred();
    mockWrite(method, path, async () => {
      await answer.promise;
      current = after;
      return HttpResponse.json(after);
    });
    return answer;
  }

  it('shows the enrollment rejected after "Cancelar" was used while rejecting', async () => {
    const user = userEvent.setup();
    const answer = holdWrite(
      'post',
      '*/api/enrollments/:id/reject',
      detail({ status: 'rejected', rejectionReason: 'Inscrição repetida.' }),
    );
    renderRoutes('/inscricoes/enr-1');
    await user.click(await screen.findByRole('button', { name: 'Recusar' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.type(within(dialog).getByLabelText('Motivo da recusa'), 'Inscrição repetida.');
    await user.click(within(dialog).getByRole('button', { name: 'Recusar inscrição' }));
    await within(dialog).findByRole('button', { name: 'Enviando…' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    answer.release();

    expect(await screen.findByText('Recusada')).toBeInTheDocument();
  });

  it('shows the new name after "Cancelar" was used while saving the edit', async () => {
    const user = userEvent.setup();
    const base = detail();
    const answer = holdWrite('patch', '*/api/enrollments/:id', {
      ...base,
      formData: { ...base.formData, athlete: { ...base.formData.athlete, fullName: 'Maria Nova' } },
    });
    renderRoutes('/inscricoes/enr-1');
    await user.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Nome completo'), { target: { value: 'Maria Nova' } });
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    await screen.findByRole('button', { name: 'Salvando…' });
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByLabelText('Nome completo')).not.toBeInTheDocument();
    answer.release();

    expect(await screen.findByText('Maria Nova')).toBeInTheDocument();
  });

  it('shows "Em análise" after "Editar" was used while starting the review', async () => {
    const user = userEvent.setup();
    const answer = holdWrite(
      'post',
      '*/api/enrollments/:id/start-review',
      detail({ status: 'in_review' }),
    );
    renderRoutes('/inscricoes/enr-1');
    await user.click(await screen.findByRole('button', { name: 'Iniciar análise' }));
    await screen.findByRole('button', { name: 'Enviando…' });
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    await screen.findByRole('button', { name: 'Salvar alterações' });
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    answer.release();

    expect(await screen.findByText('Em análise')).toBeInTheDocument();
  });
});
