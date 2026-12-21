import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { errorBody } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { useNativeMultipart } from '@/test/native-multipart';
import { renderRoutes } from '@/test/render-routes';
import { pick } from '@/test/select';
import { shown } from '@/test/date-field';

useNativeMultipart();

const MB = 1024 * 1024;

const ID = {
  running: '3f2b8c1e-5a4d-4b6e-9c7f-1a2b3c4d5e6f',
  m100: '4a1c9d2f-6b5e-4c7f-8d80-2b3c4d5e6f70',
  m200: '5b2dae30-7c6f-4d80-9e91-3c4d5e6f7081',
  jump: '6c3ebf41-8d70-4e91-8fa2-4d5e6f708192',
  birth: '7d4fc052-9e81-4fa2-9ab3-5e6f708192a3',
  authorization: '8e50d163-afb2-40b3-8bc4-6f708192a3b4',
};

const OPTIONS = {
  modalities: [
    {
      id: ID.running,
      name: 'Corridas',
      children: [
        { id: ID.m100, name: '100 m' },
        { id: ID.m200, name: '200 m' },
      ],
    },
    { id: ID.jump, name: 'Salto em distância', children: [] },
  ],
  documentTypes: [
    { id: ID.birth, name: 'Certidão de nascimento', minorsOnly: false },
    { id: ID.authorization, name: 'Autorização dos responsáveis', minorsOnly: true },
  ],
};

const ADULT_BIRTH = '1990-03-15';
const MINOR_BIRTH = '2020-01-10';

interface Submission {
  snapshot: Record<string, unknown>;
  website: string | null;
  documents: File[];
  documentTypeIds: string[];
}

function mockOptions() {
  server.use(http.get('*/api/public/enrollment-options', () => HttpResponse.json(OPTIONS)));
}

/** Answers the submission and records what arrived, reading the multipart body for real. */
function mockSubmit(answer: () => Response | Promise<Response> = () => submitted()) {
  const received: Submission[] = [];
  server.use(
    http.post('*/api/public/enrollments', async ({ request }) => {
      const form = await request.formData();
      const website = form.get('website');
      const snapshot = form.get('snapshot');
      received.push({
        snapshot:
          typeof snapshot === 'string' ? (JSON.parse(snapshot) as Record<string, unknown>) : {},
        website: typeof website === 'string' ? website : null,
        documents: form.getAll('documents').filter((part): part is File => part instanceof File),
        documentTypeIds: form.getAll('documentTypeIds').map(String),
      });
      return answer();
    }),
  );
  return received;
}

function submitted(protocol = 'INS-2026-0043') {
  return HttpResponse.json({ protocol }, { status: 201 });
}

function setField(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function clickButton(user: UserEvent, name: string) {
  await user.click(screen.getByRole('button', { name }));
}

async function expectStep(title: string) {
  expect(await screen.findByRole('heading', { level: 2, name: title })).toBeInTheDocument();
}

interface Flow {
  birthDate: string;
  guardian?: boolean;
  modalities?: string[];
}

/** What each step needs to be valid (and a few optional fields, so the body has something to check). */
const FILL: Record<string, (user: UserEvent, flow: Flow) => Promise<void>> = {
  Atleta: async (user, flow) => {
    setField('Nome completo', 'Maria Souza');
    setField('CPF', '52998224725');
    setField('Data de nascimento', flow.birthDate);
    await pick(user, screen.getByLabelText('Sexo'), 'female');
    setField('Telefone', '64999990000');
  },
  Endereço: async (user) => {
    setField('CEP', '75901000');
    setField('Rua', 'Rua das Flores');
    setField('Número', '123');
    setField('Bairro', 'Centro');
    setField('Cidade', 'Rio Verde');
    await pick(user, screen.getByLabelText(/^Estado/), 'GO');
  },
  Escola: () => Promise.resolve(),
  Saúde: () => {
    setField('Nome do contato de emergência', 'Joana Souza');
    setField('Telefone do contato de emergência', '64988887777');
    return Promise.resolve();
  },
  Responsáveis: async (user, flow) => {
    if (!flow.guardian) return;
    await clickButton(user, 'Adicionar responsável');
    setField('Nome do responsável', 'Joana Souza');
    setField('CPF do responsável', '11144477735');
    await pick(user, screen.getByLabelText('Parentesco'), 'mother');
    setField('Telefone do responsável', '64988887777');
  },
  'Modalidades e tamanhos': async (user, flow) => {
    for (const name of flow.modalities ?? []) {
      await user.click(screen.getByRole('checkbox', { name }));
    }
  },
  Socioeconômico: () => Promise.resolve(),
  Consentimentos: async (user) => {
    await user.click(
      screen.getByRole('checkbox', {
        name: /Li e concordo com os Termos de Uso e a Política de Privacidade e sei que vou receber e-mails de serviço da escola\./,
      }),
    );
  },
  Documentos: () => Promise.resolve(),
};

/** Fills and leaves every step before `target`, then waits for `target`. */
async function goTo(user: UserEvent, target: string, flow: Flow) {
  for (;;) {
    const heading = await screen.findByRole('heading', { level: 2 });
    const current = heading.textContent ?? '';
    if (current === target) return;
    const fill = FILL[current];
    if (!fill) throw new Error(`No filler for the step "${current}" while going to "${target}"`);
    await fill(user, flow);
    await clickButton(user, 'Avançar');
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2 }).textContent).not.toBe(current);
    });
  }
}

/** Goes on with Avançar only, for steps already filled: their fillers would toggle the checkboxes. */
async function advanceTo(user: UserEvent, target: string) {
  for (;;) {
    const heading = await screen.findByRole('heading', { level: 2 });
    const current = heading.textContent ?? '';
    if (current === target) return;
    await clickButton(user, 'Avançar');
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2 }).textContent).not.toBe(current);
    });
  }
}

/** Goes back, one step at a time, until `target` is the current step. */
async function backTo(user: UserEvent, target: string) {
  for (;;) {
    const heading = await screen.findByRole('heading', { level: 2 });
    const current = heading.textContent ?? '';
    if (current === target) return;
    await clickButton(user, 'Voltar');
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2 }).textContent).not.toBe(current);
    });
  }
}

function open() {
  mockOptions();
  const user = userEvent.setup({ applyAccept: false });
  renderRoutes('/inscricao');
  return user;
}

function pdf(name: string, bytes = 1024) {
  return new File([new Uint8Array(bytes)], name, { type: 'application/pdf' });
}

describe('the public enrollment page', () => {
  it('opens at /inscricao without login or navigation, with the shield and the foundation name', async () => {
    open();
    expect(await screen.findByRole('heading', { level: 1, name: 'Inscrição' })).toBeInTheDocument();
    expect(screen.getByText('Escolinha de Atletismo e Fundação Social JP')).toBeInTheDocument();
    expect(document.querySelector('img[src="/brand/shield.svg"]')).not.toBeNull();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    await expectStep('Atleta');
  });

  it('shows the progress of the steps', async () => {
    const user = open();
    await expectStep('Atleta');
    expect(screen.getByText('Etapa 1 de 10')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Progresso da inscrição' })).toHaveAttribute(
      'value',
      '1',
    );
    await goTo(user, 'Endereço', { birthDate: ADULT_BIRTH });
    expect(screen.getByText('Etapa 2 de 10')).toBeInTheDocument();
  });

  it('blocks the athlete step on an invalid CPF, with the message next to the field', async () => {
    const user = open();
    await expectStep('Atleta');
    await FILL.Atleta?.(user, { birthDate: ADULT_BIRTH });
    setField('CPF', '11111111111');
    await clickButton(user, 'Avançar');

    const cpf = await screen.findByLabelText('CPF');
    expect(cpf).toHaveAttribute('aria-invalid', 'true');
    const describedBy = cpf.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(describedBy)).toHaveTextContent(
      'CPF inválido. Confira os números.',
    );
    await expectStep('Atleta');
  });

  it('takes the error away as soon as the field is fixed, without waiting for Avançar', async () => {
    const user = open();
    await expectStep('Atleta');
    await FILL.Atleta?.(user, { birthDate: ADULT_BIRTH });
    setField('CPF', '11111111111');
    await clickButton(user, 'Avançar');
    expect(await screen.findByText('CPF inválido. Confira os números.')).toBeInTheDocument();

    setField('CPF', '52998224725');
    await waitFor(() => {
      expect(screen.queryByText('CPF inválido. Confira os números.')).not.toBeInTheDocument();
    });
    expect(screen.getByLabelText('CPF')).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('shows required-field errors in pt-BR when the first step is empty', async () => {
    const user = open();
    await expectStep('Atleta');
    await clickButton(user, 'Avançar');
    expect(await screen.findAllByText('Preencha este campo.')).not.toHaveLength(0);
    expect(screen.getAllByText('Escolha uma opção.')).toHaveLength(1);
    await expectStep('Atleta');
  });

  it('masks the CPF, the phone and the CEP as the user types', async () => {
    const user = open();
    await expectStep('Atleta');
    await user.type(screen.getByLabelText('CPF'), '52998224725');
    await user.type(screen.getByLabelText('Telefone'), '64999990000');
    expect(screen.getByLabelText('CPF')).toHaveValue('529.982.247-25');
    expect(screen.getByLabelText('Telefone')).toHaveValue('(64) 99999-0000');
    await goTo(user, 'Endereço', { birthDate: ADULT_BIRTH });
    await user.type(screen.getByLabelText('CEP'), '75901000');
    expect(screen.getByLabelText('CEP')).toHaveValue('75901-000');
  });

  it('keeps what was typed when going back', async () => {
    const user = open();
    await goTo(user, 'Endereço', { birthDate: ADULT_BIRTH });
    await clickButton(user, 'Voltar');
    await expectStep('Atleta');
    expect(screen.getByLabelText('Nome completo')).toHaveValue('Maria Souza');
    expect(screen.getByLabelText('CPF')).toHaveValue('529.982.247-25');
    expect(screen.getByLabelText('Data de nascimento')).toHaveValue(shown(ADULT_BIRTH));
  });

  it('has no Voltar button on the first step', async () => {
    open();
    await expectStep('Atleta');
    expect(screen.queryByRole('button', { name: 'Voltar' })).not.toBeInTheDocument();
  });
});

describe('the state field', () => {
  it('is a labelled select with the 27 UFs and an empty Selecione option first', async () => {
    const user = open();
    await goTo(user, 'Endereço', { birthDate: ADULT_BIRTH });
    await user.click(screen.getByRole('combobox', { name: /^Estado/ }));
    const options = within(await screen.findByRole('listbox')).getAllByRole('option');
    expect(options).toHaveLength(28);
    expect(options[0]).toHaveAttribute('data-value', '');
    expect(options[0]).toHaveTextContent('Selecione');
    expect(options.slice(1).map((option) => option.getAttribute('data-value'))).toEqual([
      'AC',
      'AL',
      'AP',
      'AM',
      'BA',
      'CE',
      'DF',
      'ES',
      'GO',
      'MA',
      'MT',
      'MS',
      'MG',
      'PA',
      'PB',
      'PR',
      'PE',
      'PI',
      'RJ',
      'RN',
      'RS',
      'RO',
      'RR',
      'SC',
      'SP',
      'SE',
      'TO',
    ]);
    expect(options.find((option) => option.dataset.value === 'GO')).toHaveTextContent('GO — Goiás');
  });

  it('blocks the address step without a state, in pt-BR', async () => {
    const user = open();
    await goTo(user, 'Endereço', { birthDate: ADULT_BIRTH });
    await FILL.Endereço?.(user, { birthDate: ADULT_BIRTH });
    await pick(user, screen.getByLabelText(/^Estado/), '');
    await clickButton(user, 'Avançar');
    expect(await screen.findByText('Escolha uma opção.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Estado/)).toHaveAttribute('aria-invalid', 'true');
    await expectStep('Endereço');
  });
});

describe('guardians', () => {
  it('blocks a minor without a guardian', async () => {
    const user = open();
    await goTo(user, 'Responsáveis', { birthDate: MINOR_BIRTH });
    expect(screen.getByText(/menor de 18 anos/)).toBeInTheDocument();
    await clickButton(user, 'Avançar');
    expect(
      await screen.findByText('Atleta menor de 18 anos precisa de pelo menos um responsável.'),
    ).toBeInTheDocument();
    await expectStep('Responsáveis');
  });

  it('lets a minor go on once a guardian is filled in', async () => {
    const user = open();
    await goTo(user, 'Modalidades e tamanhos', { birthDate: MINOR_BIRTH, guardian: true });
    await expectStep('Modalidades e tamanhos');
  });

  it('lets an adult skip the guardians', async () => {
    const user = open();
    await goTo(user, 'Responsáveis', { birthDate: ADULT_BIRTH });
    expect(screen.getByText(/opcional/i)).toBeInTheDocument();
    await clickButton(user, 'Avançar');
    await expectStep('Modalidades e tamanhos');
  });

  it('checks each guardian field, with the message next to it', async () => {
    const user = open();
    await goTo(user, 'Responsáveis', { birthDate: MINOR_BIRTH });
    await clickButton(user, 'Adicionar responsável');
    setField('Nome do responsável', 'Joana Souza');
    setField('CPF do responsável', '11111111111');
    await clickButton(user, 'Avançar');
    expect(await screen.findByText('CPF inválido. Confira os números.')).toBeInTheDocument();
    expect(screen.getByLabelText('Telefone do responsável')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it('removes a guardian', async () => {
    const user = open();
    await goTo(user, 'Responsáveis', { birthDate: ADULT_BIRTH });
    await clickButton(user, 'Adicionar responsável');
    expect(screen.getByRole('group', { name: 'Responsável 1' })).toBeInTheDocument();
    await clickButton(user, 'Remover responsável 1');
    expect(screen.queryByRole('group', { name: 'Responsável 1' })).not.toBeInTheDocument();
  });
});

describe('modalities and consents', () => {
  it('lists the modalities from the API, grouped, with the ones without children on their own', async () => {
    const user = open();
    await goTo(user, 'Modalidades e tamanhos', { birthDate: ADULT_BIRTH });
    const group = screen.getByRole('group', { name: 'Corridas' });
    expect(within(group).getByRole('checkbox', { name: '100 m' })).toBeInTheDocument();
    expect(within(group).getByRole('checkbox', { name: '200 m' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Salto em distância' })).toBeInTheDocument();
  });

  it('asks for one agreement checkbox with links to terms and privacy policy and no image consent', async () => {
    const user = open();
    await goTo(user, 'Consentimentos', { birthDate: ADULT_BIRTH });
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(1);
    const agreement = screen.getByRole('checkbox', {
      name: /Li e concordo com os Termos de Uso e a Política de Privacidade e sei que vou receber e-mails de serviço da escola\./,
    });
    expect(agreement).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: /uso de imagem/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('checkbox', { name: /tratamento dos dados/ }),
    ).not.toBeInTheDocument();

    const terms = screen.getByRole('link', { name: 'Termos de Uso' });
    expect(terms).toHaveAttribute('href', 'http://localhost:3100/termos');
    expect(terms).toHaveAttribute('target', '_blank');
    expect(terms).toHaveAttribute('rel', 'noopener noreferrer');

    const privacy = screen.getByRole('link', { name: 'Política de Privacidade' });
    expect(privacy).toHaveAttribute('href', 'http://localhost:3100/privacidade');
    expect(privacy).toHaveAttribute('target', '_blank');
    expect(privacy).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('blocks the consent step without the agreement', async () => {
    const user = open();
    await goTo(user, 'Consentimentos', { birthDate: ADULT_BIRTH });
    await clickButton(user, 'Avançar');
    expect(
      await screen.findByText('Para enviar a inscrição, aceite os termos.'),
    ).toBeInTheDocument();
    await expectStep('Consentimentos');
  });
});

describe('documents', () => {
  it('offers every document type, all optional, and hides the ones only for minors from an adult', async () => {
    const user = open();
    await goTo(user, 'Documentos', { birthDate: ADULT_BIRTH });
    expect(screen.getByLabelText('Certidão de nascimento')).toBeInTheDocument();
    expect(screen.queryByLabelText('Autorização dos responsáveis')).not.toBeInTheDocument();
    await clickButton(user, 'Avançar');
    await expectStep('Revisão');
  });

  it('offers the types for minors when the athlete is a minor', async () => {
    const user = open();
    await goTo(user, 'Documentos', { birthDate: MINOR_BIRTH, guardian: true });
    expect(screen.getByLabelText('Autorização dos responsáveis')).toBeInTheDocument();
  });

  it('does not send a file of a minors-only type once the athlete turns adult', async () => {
    const received = mockSubmit();
    const user = open();
    await goTo(user, 'Documentos', { birthDate: MINOR_BIRTH, guardian: true });
    await user.upload(
      screen.getByLabelText('Autorização dos responsáveis'),
      pdf('autorizacao.pdf'),
    );
    expect(await screen.findByText('autorizacao.pdf')).toBeInTheDocument();

    await backTo(user, 'Atleta');
    fireEvent.change(screen.getByLabelText('Data de nascimento'), {
      target: { value: ADULT_BIRTH },
    });
    await advanceTo(user, 'Documentos');
    expect(screen.queryByLabelText('Autorização dos responsáveis')).not.toBeInTheDocument();
    expect(screen.queryByText('autorizacao.pdf')).not.toBeInTheDocument();

    await advanceTo(user, 'Revisão');
    await clickButton(user, 'Enviar inscrição');
    expect(await screen.findByRole('heading', { name: 'Inscrição enviada' })).toBeInTheDocument();
    expect(received).toHaveLength(1);
    expect(received[0]!.documents).toEqual([]);
    expect(received[0]!.documentTypeIds).toEqual([]);
  });

  it('shows the type and size limits next to each file picker, linked with aria-describedby', async () => {
    const user = open();
    await goTo(user, 'Documentos', { birthDate: MINOR_BIRTH, guardian: true });
    for (const name of ['Certidão de nascimento', 'Autorização dos responsáveis']) {
      expect(screen.getByLabelText(name)).toHaveAccessibleDescription(
        'PDF, JPEG, PNG ou WEBP, até 10 MB',
      );
    }
    expect(screen.getByText(/no máximo 6 arquivos, com até 30 MB no total/)).toBeInTheDocument();
  });

  it('refuses a file of another type, in pt-BR', async () => {
    const user = open();
    await goTo(user, 'Documentos', { birthDate: ADULT_BIRTH });
    await user.upload(
      screen.getByLabelText('Certidão de nascimento'),
      new File(['x'], 'ficha.docx', { type: 'application/msword' }),
    );
    expect(
      await screen.findByText('ficha.docx: envie um arquivo PDF, JPEG, PNG ou WEBP.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Remover arquivo ficha.docx')).not.toBeInTheDocument();
  });

  it('refuses a file over 10 MB, in pt-BR', async () => {
    const user = open();
    await goTo(user, 'Documentos', { birthDate: ADULT_BIRTH });
    await user.upload(
      screen.getByLabelText('Certidão de nascimento'),
      pdf('grande.pdf', 10 * MB + 1),
    );
    expect(
      await screen.findByText('grande.pdf: o arquivo passa do limite de 10 MB.'),
    ).toBeInTheDocument();
  });

  it('refuses a seventh file and more than 30 MB in total', async () => {
    const user = open();
    await goTo(user, 'Documentos', { birthDate: ADULT_BIRTH });
    const input = screen.getByLabelText('Certidão de nascimento');
    await user.upload(
      input,
      [1, 2, 3, 4, 5, 6].map((n) => pdf(`pagina-${n}.pdf`)),
    );
    await user.upload(input, pdf('pagina-7.pdf'));
    expect(await screen.findByText('Envie no máximo 6 arquivos.')).toBeInTheDocument();
    expect(screen.queryByText('pagina-7.pdf')).not.toBeInTheDocument();
  });

  it('refuses more than 30 MB in total', async () => {
    const user = open();
    await goTo(user, 'Documentos', { birthDate: ADULT_BIRTH });
    const input = screen.getByLabelText('Certidão de nascimento');
    await user.upload(
      input,
      [1, 2, 3].map((n) => pdf(`parte-${n}.pdf`, 9 * MB)),
    );
    await user.upload(input, pdf('parte-4.pdf', 9 * MB));
    expect(
      await screen.findByText('Os arquivos passam do limite de 30 MB no total.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('parte-4.pdf')).not.toBeInTheDocument();
  });

  it('removes a file that was added', async () => {
    const user = open();
    await goTo(user, 'Documentos', { birthDate: ADULT_BIRTH });
    await user.upload(screen.getByLabelText('Certidão de nascimento'), pdf('certidao.pdf'));
    expect(await screen.findByText('certidao.pdf')).toBeInTheDocument();
    await clickButton(user, 'Remover arquivo certidao.pdf');
    expect(screen.queryByText('certidao.pdf')).not.toBeInTheDocument();
  });
});

describe('review and sending', () => {
  it('shows everything that was typed before sending', async () => {
    const user = open();
    await goTo(user, 'Revisão', {
      birthDate: ADULT_BIRTH,
      modalities: ['100 m', 'Salto em distância'],
    });
    expect(screen.getByText('Maria Souza')).toBeInTheDocument();
    expect(screen.getByText('529.982.247-25')).toBeInTheDocument();
    expect(screen.getByText('15/03/1990')).toBeInTheDocument();
    expect(screen.getByText('Feminino')).toBeInTheDocument();
    expect(screen.getAllByText('(64) 99999-0000').length).toBeGreaterThan(0);
    expect(screen.getByText('Rua das Flores')).toBeInTheDocument();
    expect(screen.getByText('75901-000')).toBeInTheDocument();
    expect(screen.getByText('GO')).toBeInTheDocument();
    expect(screen.getByText('100 m, Salto em distância')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar inscrição' })).toBeEnabled();
  });

  it('shows the guardians and the documents in the review', async () => {
    const user = open();
    await goTo(user, 'Documentos', { birthDate: MINOR_BIRTH, guardian: true });
    await user.upload(
      screen.getByLabelText('Autorização dos responsáveis'),
      pdf('autorizacao.pdf'),
    );
    await clickButton(user, 'Avançar');
    await expectStep('Revisão');
    expect(screen.getByRole('group', { name: 'Responsável 1' })).toBeInTheDocument();
    expect(screen.getByText('Mãe')).toBeInTheDocument();
    expect(screen.getByText(/autorizacao\.pdf/)).toBeInTheDocument();
  });

  it('sends the right body for an adult without guardians', async () => {
    const received = mockSubmit();
    const user = open();
    await goTo(user, 'Revisão', { birthDate: ADULT_BIRTH, modalities: ['100 m'] });
    await clickButton(user, 'Enviar inscrição');

    expect(await screen.findByRole('heading', { name: 'Inscrição enviada' })).toBeInTheDocument();
    expect(received).toHaveLength(1);
    const [body] = received;
    expect(body?.website).toBe('');
    expect(body?.documents).toHaveLength(0);
    expect(body?.documentTypeIds).toEqual([]);
    expect(body?.snapshot).toMatchObject({
      athlete: {
        fullName: 'Maria Souza',
        cpf: '52998224725',
        birthDate: ADULT_BIRTH,
        sex: 'female',
        phone: '64999990000',
      },
      address: {
        zip: '75901000',
        street: 'Rua das Flores',
        number: '123',
        district: 'Centro',
        city: 'Rio Verde',
        state: 'GO',
      },
      emergencyContact: { name: 'Joana Souza', phone: '64988887777' },
      modalityIds: [ID.m100],
      agreementAccepted: true,
      guardians: [],
    });
    expect(body?.snapshot).not.toHaveProperty('imageConsent');
    expect(body?.snapshot).not.toHaveProperty('dataConsent');
  });

  it('sends a minor with the guardian and the documents, one document type id per file', async () => {
    const received = mockSubmit();
    const user = open();
    await goTo(user, 'Documentos', { birthDate: MINOR_BIRTH, guardian: true });
    await user.upload(screen.getByLabelText('Certidão de nascimento'), pdf('certidao.pdf'));
    await user.upload(screen.getByLabelText('Autorização dos responsáveis'), [
      pdf('autorizacao-1.pdf'),
      pdf('autorizacao-2.pdf'),
    ]);
    await clickButton(user, 'Avançar');
    await clickButton(user, 'Enviar inscrição');

    expect(await screen.findByRole('heading', { name: 'Inscrição enviada' })).toBeInTheDocument();
    const [body] = received;
    expect(body?.documents.map((file) => file.name)).toEqual([
      'certidao.pdf',
      'autorizacao-1.pdf',
      'autorizacao-2.pdf',
    ]);
    expect(body?.documentTypeIds).toEqual([ID.birth, ID.authorization, ID.authorization]);
    expect(body?.snapshot).toMatchObject({
      guardians: [
        {
          fullName: 'Joana Souza',
          cpf: '11144477735',
          relationship: 'mother',
          phone: '64988887777',
        },
      ],
    });
  });

  it('shows the protocol and what happens next on success', async () => {
    mockSubmit(() => submitted('INS-2026-0043'));
    const user = open();
    await goTo(user, 'Revisão', { birthDate: ADULT_BIRTH });
    await clickButton(user, 'Enviar inscrição');

    expect(await screen.findByRole('heading', { name: 'Inscrição enviada' })).toBeInTheDocument();
    expect(screen.getByText('INS-2026-0043')).toBeInTheDocument();
    expect(screen.getByText(/entrar em contato/)).toBeInTheDocument();
    expect(screen.queryByText('Maria Souza')).not.toBeInTheDocument();
  });

  it('disables the button and says it is sending while the request is open', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockSubmit(async () => {
      await gate;
      return submitted();
    });
    const user = open();
    await goTo(user, 'Revisão', { birthDate: ADULT_BIRTH });
    await clickButton(user, 'Enviar inscrição');

    const sending = await screen.findByRole('button', { name: 'Enviando…' });
    expect(sending).toBeDisabled();
    release();
    expect(await screen.findByRole('heading', { name: 'Inscrição enviada' })).toBeInTheDocument();
  });

  it('shows the rate limit message and keeps the typed data', async () => {
    mockSubmit(() =>
      HttpResponse.json(errorBody('rate_limited', 'Muitas tentativas. Tente de novo mais tarde.'), {
        status: 429,
      }),
    );
    const user = open();
    await goTo(user, 'Revisão', { birthDate: ADULT_BIRTH });
    await clickButton(user, 'Enviar inscrição');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Muitas tentativas. Tente de novo mais tarde.',
    );
    expect(screen.getByRole('button', { name: 'Enviar inscrição' })).toBeEnabled();
    expect(screen.getByText('Maria Souza')).toBeInTheDocument();
    await clickButton(user, 'Voltar');
    await clickButton(user, 'Voltar');
    await clickButton(user, 'Voltar');
    await clickButton(user, 'Voltar');
    await clickButton(user, 'Voltar');
    await clickButton(user, 'Voltar');
    await clickButton(user, 'Voltar');
    await clickButton(user, 'Voltar');
    await clickButton(user, 'Voltar');
    await expectStep('Atleta');
    expect(screen.getByLabelText('Nome completo')).toHaveValue('Maria Souza');
  });

  it('shows a generic message, never the raw error, on a server error', async () => {
    mockSubmit(() =>
      HttpResponse.json(errorBody('internal_error', 'stack trace at db.ts:42'), { status: 500 }),
    );
    const user = open();
    await goTo(user, 'Revisão', { birthDate: ADULT_BIRTH });
    await clickButton(user, 'Enviar inscrição');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não foi possível enviar a inscrição agora.');
    expect(alert).not.toHaveTextContent('stack trace');
    expect(screen.getByRole('button', { name: 'Enviar inscrição' })).toBeEnabled();
  });

  it.each([
    [
      'an HTML body',
      () =>
        new HttpResponse('<h1>Request Entity Too Large</h1>', {
          status: 413,
          headers: { 'content-type': 'text/html' },
        }),
    ],
    ['a plain text body', () => new HttpResponse('too big', { status: 413 })],
    [
      'a body in the server framework shape',
      () =>
        HttpResponse.json(
          {
            statusCode: 413,
            code: 'FST_ERR_CTP_BODY_TOO_LARGE',
            error: 'Payload Too Large',
            message: 'Request body is too large',
          },
          { status: 413 },
        ),
    ],
    ['an empty body', () => new HttpResponse(null, { status: 413 })],
  ])(
    'explains the file limits on a 413 with %s, and takes the family to the documents',
    async (_name, answer) => {
      mockSubmit(answer);
      const user = open();
      await goTo(user, 'Documentos', { birthDate: ADULT_BIRTH });
      await user.upload(screen.getByLabelText('Certidão de nascimento'), pdf('certidao.pdf'));
      await clickButton(user, 'Avançar');
      await clickButton(user, 'Enviar inscrição');

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Os arquivos são grandes demais para o envio.');
      expect(alert).toHaveTextContent('10 MB');
      expect(alert).toHaveTextContent('30 MB');
      expect(alert).toHaveTextContent('Remova ou troque um arquivo');
      expect(screen.getByRole('button', { name: 'Enviar inscrição' })).toBeEnabled();

      await clickButton(user, 'Ir para Documentos');
      await expectStep('Documentos');
      expect(screen.getByText('certidao.pdf')).toBeInTheDocument();
      await clickButton(user, 'Voltar');
      await clickButton(user, 'Voltar');
      await clickButton(user, 'Voltar');
      await clickButton(user, 'Voltar');
      await clickButton(user, 'Voltar');
      await clickButton(user, 'Voltar');
      await clickButton(user, 'Voltar');
      await clickButton(user, 'Voltar');
      await expectStep('Atleta');
      expect(screen.getByLabelText('Nome completo')).toHaveValue('Maria Souza');
    },
  );

  it('shows the API message for a rejected file', async () => {
    mockSubmit(() =>
      HttpResponse.json(errorBody('file_too_large', 'O arquivo passa do limite de 10 MB.'), {
        status: 400,
      }),
    );
    const user = open();
    await goTo(user, 'Revisão', { birthDate: ADULT_BIRTH });
    await clickButton(user, 'Enviar inscrição');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'O arquivo passa do limite de 10 MB.',
    );
  });

  it('sends nothing the form does not know: the answer for a known CPF looks like any other', async () => {
    mockSubmit(() => submitted('INS-2026-0099'));
    const user = open();
    await goTo(user, 'Revisão', { birthDate: ADULT_BIRTH });
    await clickButton(user, 'Enviar inscrição');
    expect(await screen.findByText('INS-2026-0099')).toBeInTheDocument();
    expect(screen.queryByText(/já (existe|cadastrad)/i)).not.toBeInTheDocument();
  });
});

describe('privacy and spam protection', () => {
  it('has a honeypot that is empty, out of the tab order and hidden from the accessibility tree', async () => {
    open();
    await expectStep('Atleta');
    const honeypot = document.querySelector<HTMLInputElement>('input[name="website"]');
    expect(honeypot).not.toBeNull();
    expect(honeypot?.value).toBe('');
    expect(honeypot).toHaveAttribute('tabindex', '-1');
    expect(honeypot).toHaveAttribute('autocomplete', 'off');
    expect(honeypot?.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.queryByRole('textbox', { name: /não preencha/i })).not.toBeInTheDocument();
  });

  it('saves nothing in the browser storage, health data included', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    mockSubmit();
    const user = open();
    await goTo(user, 'Saúde', { birthDate: ADULT_BIRTH });
    await FILL.Saúde?.(user, { birthDate: ADULT_BIRTH });
    setField('Alergias (opcional)', 'Amendoim');
    await clickButton(user, 'Avançar');
    await goTo(user, 'Revisão', { birthDate: ADULT_BIRTH });
    await clickButton(user, 'Enviar inscrição');
    await screen.findByRole('heading', { name: 'Inscrição enviada' });

    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
    setItem.mockRestore();
  });

  it('opens an empty form in a new visit after a submission: no field, no file, step 1, nothing stored', async () => {
    mockSubmit(() => submitted('INS-2026-0077'));
    const user = open();
    await goTo(user, 'Saúde', { birthDate: ADULT_BIRTH });
    await FILL.Saúde?.(user, { birthDate: ADULT_BIRTH });
    setField('Alergias (opcional)', 'Amendoim');
    await clickButton(user, 'Avançar');
    await goTo(user, 'Documentos', { birthDate: ADULT_BIRTH });
    await user.upload(screen.getByLabelText('Certidão de nascimento'), pdf('certidao.pdf'));
    await goTo(user, 'Revisão', { birthDate: ADULT_BIRTH });
    await clickButton(user, 'Enviar inscrição');
    expect(await screen.findByRole('heading', { name: 'Inscrição enviada' })).toBeInTheDocument();

    // A new visit to /inscricao: the component tree is gone and the page is rendered again.
    cleanup();
    renderRoutes('/inscricao');
    await expectStep('Atleta');
    expect(screen.getByText(/^Etapa 1 de/)).toBeInTheDocument();
    expect(screen.getByLabelText('Nome completo')).toHaveValue('');
    expect(screen.getByLabelText('CPF')).toHaveValue('');
    expect(screen.queryByText('Maria Souza')).not.toBeInTheDocument();

    await goTo(user, 'Saúde', { birthDate: ADULT_BIRTH });
    expect(screen.getByLabelText('Alergias (opcional)')).toHaveValue('');
    await goTo(user, 'Documentos', { birthDate: ADULT_BIRTH });
    expect(screen.queryByText('certidao.pdf')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remover arquivo/ })).not.toBeInTheDocument();

    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
  });

  it('labels every field of the first step', async () => {
    open();
    await expectStep('Atleta');
    for (const input of screen.getAllByRole('textbox')) {
      expect(input).toHaveAccessibleName();
    }
    expect(screen.getByLabelText('Sexo')).toHaveAccessibleName('Sexo');
  });

  describe('the foundation contact', () => {
    function expectContact(scope: HTMLElement) {
      const whatsapp = within(scope).getByRole('link', { name: /\(64\) 99273-7883/ });
      expect(whatsapp).toHaveAttribute('href', 'https://wa.me/5564992737883');
      expect(whatsapp).toHaveClass('min-h-11');
      const email = within(scope).getByRole('link', {
        name: 'escolinhadeatletismojp@gmail.com',
      });
      expect(email).toHaveAttribute('href', 'mailto:escolinhadeatletismojp@gmail.com');
      expect(email).toHaveClass('min-h-11');
      expect(
        within(scope).getByText(
          'Rua 24 esq. c/ Av. 77, nº 636, Bairro Martins, CEP 75904-105, Rio Verde - GO',
        ),
      ).toBeInTheDocument();
    }

    it('is on the consents step', async () => {
      const user = open();
      await goTo(user, 'Consentimentos', { birthDate: ADULT_BIRTH });
      expectContact(screen.getByRole('region', { name: 'Contato da fundação' }));
    });

    it('is on the success screen', async () => {
      mockSubmit();
      const user = open();
      await goTo(user, 'Revisão', { birthDate: ADULT_BIRTH });
      await clickButton(user, 'Enviar inscrição');
      await screen.findByRole('heading', { name: 'Inscrição enviada' });
      expectContact(screen.getByRole('region', { name: 'Contato da fundação' }));
    });
  });

  it('"Inscrever outro atleta" restarts the wizard at step 1 with empty fields', async () => {
    mockSubmit();
    const user = open();
    await goTo(user, 'Revisão', { birthDate: ADULT_BIRTH });
    await clickButton(user, 'Enviar inscrição');
    await screen.findByRole('heading', { name: 'Inscrição enviada' });

    await user.click(screen.getByRole('button', { name: 'Inscrever outro atleta' }));

    await expectStep('Atleta');
    expect(screen.getByText('Etapa 1 de 10')).toBeInTheDocument();
    expect(screen.getByLabelText('Nome completo')).toHaveValue('');
    expect(screen.getByLabelText('CPF')).toHaveValue('');
    expect(screen.queryByRole('heading', { name: 'Inscrição enviada' })).not.toBeInTheDocument();
  });
});
