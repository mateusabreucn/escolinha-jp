import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseMarkdown, type MarkdownDocument } from '@escolinha/shared';

export type LegalSlug = 'privacidade' | 'termos';

export interface LegalPlaceholders {
  name?: string | null;
  email?: string | null;
}

const DEFAULT_NAME = 'Escolinha de Atletismo e Fundação Social JP';
const DEFAULT_EMAIL = 'escolinhadeatletismojp@gmail.com';

const LEGAL_FILENAMES: Record<LegalSlug, string> = {
  privacidade: 'privacidade.md',
  termos: 'termos.md',
};

/**
 * Reads a legal Markdown file from `apps/site/content/legal/`, fills in foundation fields
 * (`name`, `email`) and parses it with the limited Markdown parser (M8-D5, M9-D16). The CNPJ is written
 * in the texts: the public API never returns it (M9-D11).
 */
export async function loadLegalDocument(
  slug: LegalSlug,
  placeholders: LegalPlaceholders,
): Promise<MarkdownDocument> {
  const filename = LEGAL_FILENAMES[slug];
  const raw = await readFile(join(process.cwd(), 'content', 'legal', filename), 'utf8');
  const name = placeholders.name?.trim() || DEFAULT_NAME;
  const email = placeholders.email?.trim() || DEFAULT_EMAIL;

  const interpolated = raw.replaceAll('{{name}}', name).replaceAll('{{email}}', email);

  return parseMarkdown(interpolated);
}
