import { plainText } from '@escolinha/shared';
import { describe, expect, it } from 'vitest';
import { loadLegalDocument } from './legal';

describe('legal Markdown documents', () => {
  it('loads privacidade and termos and interpolates foundation name, e-mail and optional CNPJ', async () => {
    const privacidade = await loadLegalDocument('privacidade', {
      name: 'Escolinha de Atletismo e Fundação Social JP',
      email: 'contato@escolinhajp.com.br',
      cnpj: '12.345.678/0001-90',
    });
    const privacidadeText = plainText(privacidade);
    expect(privacidadeText).toContain('Escolinha de Atletismo e Fundação Social JP');
    expect(privacidadeText).toContain('contato@escolinhajp.com.br');
    expect(privacidadeText).toContain('12.345.678/0001-90');
    expect(privacidadeText).not.toContain('{{');
    expect(privacidadeText).not.toMatch(/[\u2013\u2014]/);

    const termos = await loadLegalDocument('termos', {
      name: 'Escolinha JP',
      email: 'escolinhadeatletismojp@gmail.com',
      cnpj: null,
    });
    const termosText = plainText(termos);
    expect(termosText).toContain('Escolinha JP');
    expect(termosText).toContain('escolinhadeatletismojp@gmail.com');
    expect(termosText).not.toContain('{{');
    expect(termosText).not.toMatch(/[\u2013\u2014]/);
  });
});
