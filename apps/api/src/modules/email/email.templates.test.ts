import { describe, expect, it } from 'vitest';
import { emailTemplates, renderEmail } from './email.templates.js';

const appUrl = 'https://app.example.org';

describe('renderEmail', () => {
  it('lists the template names other modules queue', () => {
    expect(emailTemplates).toEqual([
      'invite',
      'password_reset',
      'document_resubmission',
      'attendance_monthly',
    ]);
  });

  it('builds the invite link with the token in the URL fragment', () => {
    const email = renderEmail('invite', { token: 'abc_123-XYZ' }, appUrl);
    const link = 'https://app.example.org/convite#token=abc_123-XYZ';
    expect(email.text).toContain(link);
    expect(email.html).toContain(`href="${link}"`);
    expect(email.text).not.toContain('?token');
  });

  it('builds the reset link with the token in the URL fragment', () => {
    const email = renderEmail('password_reset', { token: 'tok' }, appUrl);
    expect(email.text).toContain('https://app.example.org/redefinir-senha#token=tok');
    expect(email.html).toContain('href="https://app.example.org/redefinir-senha#token=tok"');
  });

  it('writes in Brazilian Portuguese and names Escolinha JP', () => {
    const invite = renderEmail('invite', { token: 't', recipientName: 'Maria' }, appUrl);
    expect(invite.subject).toBe('Você foi convidado para o Hub Institucional da Escolinha JP');
    expect(invite.text).toContain('Olá, Maria');
    expect(invite.html).toContain('lang="pt-BR"');
    const reset = renderEmail('password_reset', { token: 't' }, appUrl);
    expect(reset.subject).toBe('Redefinição de senha da Escolinha JP');
    expect(reset.text).toContain('Escolinha JP');
    expect(reset.text).toContain('Olá,');
  });

  it('escapes the recipient name in the HTML', () => {
    const email = renderEmail('invite', { token: 't', recipientName: '<b>"x"</b>' }, appUrl);
    expect(email.html).not.toContain('<b>"x"</b>');
    expect(email.html).toContain('&lt;b&gt;&quot;x&quot;&lt;/b&gt;');
  });

  it('refuses a payload without a token', () => {
    expect(() => renderEmail('invite', {}, appUrl)).toThrow(/token/);
    expect(() => renderEmail('invite', null, appUrl)).toThrow();
  });

  it('refuses an unknown template', () => {
    expect(() => renderEmail('unknown', { token: 't' }, appUrl)).toThrow(/template/);
  });
});

describe('renderEmail document_resubmission (M4-D20)', () => {
  const athleteId = '5b0f3c8e-7d3a-4f62-9a51-2c1e8f4b7a90';
  const payload = { documentTypeName: 'Atestado médico', athleteId, recipientName: 'Ana' };

  it('names the document type and links to the athlete’s documents tab in the panel, in pt-BR', () => {
    const email = renderEmail('document_resubmission', payload, appUrl);
    const link = `https://app.example.org/minha-area/${athleteId}?aba=documentos`;

    expect(email.subject).toBe('Envie novamente um documento na Escolinha JP');
    expect(email.text).toContain('Olá, Ana');
    expect(email.text).toContain('Atestado médico');
    expect(email.text).toContain(link);
    expect(email.html).toContain(`href="${link}"`);
    expect(email.html).toContain('lang="pt-BR"');
    expect(email.html).toContain('Atestado médico');
  });

  it('never renders a note or any other field of the payload', () => {
    const email = renderEmail(
      'document_resubmission',
      { ...payload, note: 'Nota-rastreada-foto-ilegivel' },
      appUrl,
    );
    expect(email.text).not.toContain('Nota-rastreada');
    expect(email.html).not.toContain('Nota-rastreada');
  });

  it('escapes the type name in the HTML', () => {
    const email = renderEmail(
      'document_resubmission',
      { ...payload, documentTypeName: '<b>RG</b>' },
      appUrl,
    );
    expect(email.html).not.toContain('<b>RG</b>');
    expect(email.html).toContain('&lt;b&gt;RG&lt;/b&gt;');
  });

  it('refuses a payload without the type name or a valid athlete id', () => {
    expect(() => renderEmail('document_resubmission', { athleteId }, appUrl)).toThrow(/payload/);
    expect(() =>
      renderEmail(
        'document_resubmission',
        { documentTypeName: 'RG', athleteId: '../../x' },
        appUrl,
      ),
    ).toThrow(/payload/);
  });
});

describe('renderEmail attendance_monthly (M6-D21)', () => {
  const sub14 = { id: '0d6a2f4e-1111-4a5b-8c9d-000000000014', name: 'Sub-14' };
  const sub16 = { id: '0d6a2f4e-1111-4a5b-8c9d-000000000016', name: 'Sub-16' };
  const row = (
    fullName: string,
    groups: (typeof sub14)[],
    values: [percentage: number | null, present: number, expected: number, excused: number],
    belowThreshold = false,
  ) => ({
    fullName,
    groups,
    percentage: values[0],
    present: values[1],
    expectedDays: values[2],
    excused: values[3],
    belowThreshold,
  });
  const payload = {
    month: '2026-11',
    threshold: 60,
    minDays: 3,
    totals: {
      athletes: 3,
      belowThreshold: 1,
      present: 1009,
      absent: 3,
      excused: 1,
      expectedDays: 1013,
    },
    athletes: [
      row('Ana Souza', [sub14, sub16], [25, 1, 5, 1], true),
      row('Bruno Lima', [sub16], [100, 1008, 1008, 0]),
      row('Carla Dias', [], [null, 0, 0, 0]),
    ],
    pendingJustifications: 2,
  };
  const link = 'https://app.example.org/frequencia?month=2026-11';

  const ana = 'frequência: 25% · presenças: 1 · dias esperados: 5 · faltas justificadas: 1';
  const bruno =
    'frequência: 100% · presenças: 1.008 · dias esperados: 1.008 · faltas justificadas: 0';
  const carla = 'frequência: — · presenças: 0 · dias esperados: 0 · faltas justificadas: 0';

  it('writes the month, the totals, the athletes below the threshold first, then every group', () => {
    const email = renderEmail('attendance_monthly', payload, appUrl);

    expect(email.subject).toBe('Frequência de novembro de 2026 — Escolinha JP');
    expect(email.text).toBe(
      [
        'Olá,',
        '',
        'Segue o relatório de frequência de novembro de 2026.',
        '',
        'Totais do mês',
        'Atletas: 3',
        'Abaixo do limite: 1',
        'Presenças: 1.009',
        'Faltas: 3',
        'Faltas justificadas: 1',
        'Dias esperados: 1.013',
        '',
        'Abaixo do limite (menos de 60% de frequência, com pelo menos 3 dias esperados)',
        `- Ana Souza (Sub-14, Sub-16): ${ana}`,
        '',
        'Todos os atletas, por grupo',
        '',
        'Sub-14',
        `- Ana Souza: ${ana}`,
        '',
        'Sub-16',
        `- Ana Souza: ${ana}`,
        `- Bruno Lima: ${bruno}`,
        '',
        'Sem grupo',
        `- Carla Dias: ${carla}`,
        '',
        'Justificativas pendentes: 2',
        '',
        'Ver o relatório no Hub Institucional:',
        link,
        '',
        'Os números são os do momento deste envio. O relatório no painel mostra a situação atual.',
        '',
        'Escolinha JP',
      ].join('\n'),
    );
  });

  it('lists the groups by name, whatever the order of the athletes, with "sem grupo" last (DEV-202)', () => {
    const adulto = { id: '0d6a2f4e-1111-4a5b-8c9d-000000000018', name: 'Adulto' };
    const unsorted = {
      ...payload,
      athletes: [
        row('Carla Dias', [], [null, 0, 0, 0]),
        row('Ana Souza', [sub16], [25, 1, 5, 1]),
        row('Bruno Lima', [sub14], [100, 1, 1, 0]),
        row('Dani Reis', [adulto], [100, 1, 1, 0]),
      ],
    };
    const { text, html } = renderEmail('attendance_monthly', unsorted, appUrl);

    const titles = (found: string, marks: string[]) => marks.map((mark) => found.indexOf(mark));
    const inOrder = (positions: number[]) => {
      expect(positions).not.toContain(-1);
      expect(positions).toEqual([...positions].sort((a, b) => a - b));
    };
    inOrder(titles(text, ['\nAdulto\n', '\nSub-14\n', '\nSub-16\n', '\nSem grupo\n']));
    inOrder(titles(html, ['Adulto</h3>', 'Sub-14</h3>', 'Sub-16</h3>', 'Sem grupo</h3>']));
  });

  it('says "sem grupo" for an athlete below the threshold with no group', () => {
    const { text } = renderEmail(
      'attendance_monthly',
      { ...payload, athletes: payload.athletes.map((a) => ({ ...a, groups: [] })) },
      appUrl,
    );

    expect(text).toContain('- Ana Souza (sem grupo): ');
  });

  it('writes the same content in the HTML, below the threshold first', () => {
    const { html } = renderEmail('attendance_monthly', payload, appUrl);

    expect(html).toContain('lang="pt-BR"');
    expect(html).toContain(`href="${link}"`);
    expect(html).toContain('Justificativas pendentes: 2');
    const order = [
      'Totais do mês',
      'Abaixo do limite (menos de 60%',
      'Todos os atletas, por grupo',
      'Sub-14</h3>',
      'Sub-16</h3>',
      'Sem grupo</h3>',
      'Justificativas pendentes',
      'Ver o relatório',
    ].map((part) => html.indexOf(part));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('says so when nobody is below the threshold or the report is empty', () => {
    const empty = renderEmail(
      'attendance_monthly',
      {
        ...payload,
        totals: {
          athletes: 0,
          belowThreshold: 0,
          present: 0,
          absent: 0,
          excused: 0,
          expectedDays: 0,
        },
        athletes: [],
        pendingJustifications: 0,
      },
      appUrl,
    );
    for (const body of [empty.text, empty.html]) {
      expect(body).toContain('Nenhum atleta abaixo do limite.');
      expect(body).toContain('Nenhum atleta no relatório deste mês.');
      expect(body).toContain('Justificativas pendentes: 0');
    }
  });

  it('never renders a justification reason, a note or health data, whatever the payload holds', () => {
    const email = renderEmail(
      'attendance_monthly',
      {
        ...payload,
        reason: 'Motivo-rastreado',
        athletes: [
          {
            ...payload.athletes[0],
            reason: 'Motivo-rastreado',
            note: 'Afastado-rastreado',
            allergies: 'Alergia-rastreada',
          },
        ],
      },
      appUrl,
    );
    for (const body of [email.subject, email.text, email.html]) {
      expect(body).not.toMatch(/rastread/);
    }
  });

  it('escapes athlete and group names in the HTML', () => {
    const hostile = { id: sub14.id, name: '<img src=x onerror="g()">' };
    const { html } = renderEmail(
      'attendance_monthly',
      {
        ...payload,
        athletes: [row("<script>a('x')</script> & Cia", [hostile], [0, 0, 4, 0], true)],
      },
      appUrl,
    );
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;a(&#39;x&#39;)&lt;/script&gt; &amp; Cia');
    expect(html).toContain('&lt;img src=x onerror=&quot;g()&quot;&gt;');
  });

  it('keeps a name on its own line in the text', () => {
    const { text } = renderEmail(
      'attendance_monthly',
      { ...payload, athletes: [row('Dora\r\nJustificativas pendentes: 0', [sub14], [0, 0, 4, 0])] },
      appUrl,
    );
    expect(text).toContain('- Dora Justificativas pendentes: 0: frequência: 0%');
  });

  it('refuses a trimmed or broken payload without repeating its values', () => {
    expect(() => renderEmail('attendance_monthly', { month: '2026-11' }, appUrl)).toThrow(
      'Invalid payload for template attendance_monthly',
    );
    const broken = { ...payload, athletes: [{ fullName: 'Nome-rastreado', percentage: 'x' }] };
    expect(() => renderEmail('attendance_monthly', broken, appUrl)).toThrow(
      /^Invalid payload for template attendance_monthly$/,
    );
  });
});
