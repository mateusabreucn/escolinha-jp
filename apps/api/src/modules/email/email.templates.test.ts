import { describe, expect, it } from 'vitest';
import { emailTemplates, renderEmail } from './email.templates.js';

const appUrl = 'https://app.example.org';

describe('renderEmail', () => {
  it('lists the template names other modules queue', () => {
    expect(emailTemplates).toEqual(['invite', 'password_reset', 'document_resubmission']);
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
