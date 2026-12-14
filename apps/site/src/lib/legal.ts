import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseMarkdown, type MarkdownDocument } from '@escolinha/shared';

export type LegalSlug = 'privacidade' | 'termos';

export interface LegalPlaceholders {
  name?: string | null;
  cnpj?: string | null;
  email?: string | null;
}

const DEFAULT_NAME = 'Escolinha de Atletismo e Fundação Social JP';
const DEFAULT_CNPJ = 'a informar';
const DEFAULT_EMAIL = 'escolinhadeatletismojp@gmail.com';

const LEGAL_FILENAMES: Record<LegalSlug, string> = {
  privacidade: 'privacidade.md',
  termos: 'termos.md',
};

/**
 * Reads a legal Markdown file from `apps/site/content/legal/`, fills in foundation fields
 * (`name`, `cnpj`, `email`), and parses it with the limited Markdown parser (M8-D5, M9-D16).
 */
export async function loadLegalDocument(
  slug: LegalSlug,
  placeholders: LegalPlaceholders,
): Promise<MarkdownDocument> {
  const filename = LEGAL_FILENAMES[slug];
  const raw = await readFile(join(process.cwd(), 'content', 'legal', filename), 'utf8');
  const name = placeholders.name?.trim() || DEFAULT_NAME;
  const cnpj = placeholders.cnpj?.trim() || DEFAULT_CNPJ;
  const email = placeholders.email?.trim() || DEFAULT_EMAIL;

  const interpolated = raw
    .replaceAll('{{name}}', name)
    .replaceAll('{{cnpj}}', cnpj)
    .replaceAll('{{email}}', email);

  return parseMarkdown(interpolated);
}
