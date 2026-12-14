import { siteProblemMessage, type SitePartnerKind, type SiteRaceStatus } from '@escolinha/shared';
import { readApiError } from '@/features/auth/api-error';

export const SITE_TITLE = 'Site';
export const SITE_NO_ACCESS = 'Você não tem permissão para ver esta página.';
export const SITE_UPDATE_NOTE = 'Depois de salvar, o site é atualizado em alguns segundos.';
export const SAVED_MESSAGE = 'Salvo.';
export const EXAMPLE_BADGE = 'Exemplo';
export const EXAMPLE_HINT = 'Conteúdo de exemplo: edite para trocar pelo conteúdo real.';

export const RACES_LOAD_ERROR = 'Não foi possível carregar as corridas.';
export const PARTNERS_LOAD_ERROR = 'Não foi possível carregar os parceiros.';

export const RACE_STATUS_LABELS: Record<SiteRaceStatus, string> = {
  open: 'Inscreva-se',
  soon: 'Inscrições em breve',
  closed: 'Encerrada',
};

export const PARTNER_KIND_LABELS: Record<SitePartnerKind, string> = {
  realization: 'Realização',
  sponsor: 'Patrocinadores',
  partner: 'Parceiros',
  supervision: 'Supervisão',
  timing: 'Cronometragem',
  insurance: 'Seguro',
};

export const IMAGE_TYPE_ERROR = 'Envie imagens nos formatos JPEG, PNG ou WebP.';
export const IMAGE_SIZE_ERROR = 'A imagem passa de 5 MB. Escolha um arquivo menor.';
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** Where a server error is shown: next to a field, or at the top of the dialog. */
export type SiteErrorField = 'link' | 'image' | 'form';

const SITE_ERRORS: Record<string, { field: SiteErrorField; message: string }> = {
  invalid_url: { field: 'link', message: siteProblemMessage('invalid_url') },
  text_too_long: { field: 'form', message: siteProblemMessage('text_too_long') },
  too_many_numbers: { field: 'form', message: siteProblemMessage('too_many_numbers') },
  invalid_image: { field: 'image', message: 'Envie uma imagem em JPEG, PNG ou WebP.' },
  file_type_not_allowed: { field: 'image', message: IMAGE_TYPE_ERROR },
  file_too_large: { field: 'image', message: IMAGE_SIZE_ERROR },
  image_too_small: {
    field: 'image',
    message: 'A imagem é muito pequena. Envie uma imagem com pelo menos 100 px.',
  },
  rate_limited: {
    field: 'image',
    message: 'Há muitos envios em andamento. Aguarde um instante e tente de novo.',
  },
  year_empty: { field: 'form', message: 'O ano anterior não tem corridas para copiar.' },
  year_not_empty: {
    field: 'form',
    message: 'Este ano já tem corridas. Só é possível copiar para um ano sem corridas.',
  },
  validation_failed: { field: 'form', message: 'Verifique os campos informados.' },
  forbidden: { field: 'form', message: 'Você não tem permissão para fazer isto.' },
  not_found: { field: 'form', message: 'Este item não existe mais. Atualize a página.' },
};

/**
 * The pt-BR message of a server error and where it goes. A code this screen does not know (a
 * server error, a network failure) never shows its raw text: it gets `fallback`.
 */
export function siteErrorMessage(
  error: unknown,
  fallback: string,
): { field: SiteErrorField; message: string } {
  const code = readApiError(error)?.code;
  return (code ? SITE_ERRORS[code] : undefined) ?? { field: 'form', message: fallback };
}
