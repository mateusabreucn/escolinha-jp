import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { plainText } from '@escolinha/shared';
import { describe, expect, it } from 'vitest';
import { loadLegalDocument } from './legal';

describe('legal Markdown documents', () => {
  it('loads privacidade and termos and interpolates foundation name and e-mail and keeps the written CNPJ', async () => {
    const privacidade = await loadLegalDocument('privacidade', {
      name: 'Escolinha de Atletismo e Fundação Social JP',
      email: 'contato@escolinhajp.com.br',
    });
    const privacidadeText = plainText(privacidade);
    expect(privacidadeText).toContain('Escolinha de Atletismo e Fundação Social JP');
    expect(privacidadeText).toContain('contato@escolinhajp.com.br');
    expect(privacidadeText).toContain('07.956.862/0001-31');
    expect(privacidadeText).not.toContain('{{');
    expect(privacidadeText).not.toMatch(/[\u2013\u2014]/);

    const termos = await loadLegalDocument('termos', {
      name: 'Escolinha JP',
      email: 'escolinhadeatletismojp@gmail.com',
    });
    const termosText = plainText(termos);
    expect(termosText).toContain('Escolinha JP');
    expect(termosText).toContain('escolinhadeatletismojp@gmail.com');
    expect(termosText).toContain('07.956.862/0001-31');
    expect(termosText).not.toContain('{{');
    expect(termosText).not.toMatch(/[\u2013\u2014]/);
  });

  it.each(['privacidade', 'termos'] as const)(
    'ships a complete %s draft that says it awaits legal review',
    async (slug) => {
      const raw = readFileSync(join(process.cwd(), 'content', 'legal', `${slug}.md`), 'utf8');
      expect(raw.startsWith('**Texto em revisão jurídica.**')).toBe(true);
      expect(raw).not.toMatch(/lorem|\[inserir|em elaboração|será publicado/i);
      expect(raw).not.toMatch(/[\u2013\u2014]/);
      expect(raw).toContain('{{name}}');
      expect(raw).toContain('{{email}}');
      expect(raw).toContain('07.956.862/0001-31');
      expect(raw).not.toContain('{{cnpj}}');

      const document = await loadLegalDocument(slug, { name: 'Escola Teste', email: 'a@b.com' });
      expect(document.children.length).toBeGreaterThan(10);
      expect(plainText(document)).not.toContain('a informar');
    },
  );

  it('keeps the lawyer review notes next to the drafts', () => {
    const notes = join(process.cwd(), '..', '..', 'docs', 'legal-review-notes.md');
    expect(existsSync(notes)).toBe(true);
    expect(readFileSync(notes, 'utf8')).toContain('decisão do advogado');
  });
});
