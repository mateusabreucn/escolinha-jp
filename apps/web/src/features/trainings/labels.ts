import { client } from '@escolinha/api-client';
import type { ResultMeasurement } from '@escolinha/shared';
import { readApiError } from '@/features/auth/api-error';

export const NO_ACCESS = 'Você não tem permissão para ver esta página.';

/** What an item can record: never points (M5-D7). Typed so a new value cannot be forgotten. */
export const resultMeasurementLabels: Record<ResultMeasurement, string> = {
  time: 'Tempo',
  distance: 'Distância',
  height: 'Altura',
};

export const RESULT_MEASUREMENT_OPTIONS = Object.keys(
  resultMeasurementLabels,
) as ResultMeasurement[];

/** The API refuses a training PDF over 10 MB (M5-D15); the panel says so before the upload. */
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const PDF_HINT = 'PDF de até 10 MB.';

export const LIBRARY_ERROR = 'Não foi possível carregar os treinos.';
export const TRAINING_ERROR = 'Não foi possível carregar o treino.';
export const SAVE_ERROR = 'Não foi possível salvar o treino. Tente novamente.';
export const DUPLICATE_ERROR = 'Não foi possível duplicar o treino. Tente novamente.';
export const DELETE_ERROR = 'Não foi possível excluir o treino. Tente novamente.';
export const IN_USE = 'Este treino já foi agendado e não pode ser excluído.';

/** Refusals of a discipline link (M7-D21), from the content save or the item's own route. */
const LINK_MESSAGES: Record<string, string> = {
  discipline_not_found:
    'Uma das provas escolhidas não existe mais. Escolha outra prova no exercício.',
  discipline_inactive:
    'Uma das provas escolhidas foi desativada. Escolha outra prova no exercício.',
  discipline_not_linkable:
    'Uma das provas escolhidas não vale para recordes de treino. Escolha outra prova no exercício.',
  discipline_measurement_mismatch:
    'Uma das provas escolhidas é medida de outro jeito que o resultado do exercício. Escolha outra prova.',
  training_item_not_found: 'Este exercício não está mais no treino. Atualize a página.',
};

const SAVE_MESSAGES: Record<string, string> = {
  ...LINK_MESSAGES,
  coach_role_required: 'Só quem tem o papel de treinador(a) pode criar treinos.',
  forbidden: 'Você não tem permissão para alterar este treino.',
  training_has_feedback: 'O conteúdo não foi alterado porque o treino recebeu respostas.',
};

/** A pt-BR sentence for a refused save. The API's own text never reaches the screen. */
export function saveErrorMessage(error: unknown): string {
  const code = readApiError(error)?.code;
  return (code && SAVE_MESSAGES[code]) || SAVE_ERROR;
}

export const LINK_ERROR = 'Não foi possível salvar a prova. Tente novamente.';

/** A pt-BR sentence for a refused discipline link on a locked training. */
export function linkErrorMessage(error: unknown): string {
  const code = readApiError(error)?.code;
  if (code === 'forbidden') return 'Você não tem permissão para alterar este treino.';
  return (code && LINK_MESSAGES[code]) || LINK_ERROR;
}

export const PDF_TOO_LARGE = 'O arquivo passa de 10 MB. Escolha um PDF menor.';
export const PDF_WRONG_TYPE = 'Este arquivo não é um PDF. Escolha um arquivo PDF.';
export const PDF_RATE_LIMITED =
  'Muitos envios em pouco tempo. Aguarde um minuto e tente novamente.';
export const PDF_LOCKED = 'O treino recebeu respostas e o PDF não pode mais ser trocado.';
export const PDF_ERROR = 'Não foi possível enviar o PDF. Tente novamente.';

const PDF_MESSAGES: Record<string, string> = {
  file_too_large: PDF_TOO_LARGE,
  invalid_pdf: PDF_WRONG_TYPE,
  file_type_not_allowed: PDF_WRONG_TYPE,
  rate_limited: PDF_RATE_LIMITED,
  training_has_feedback: PDF_LOCKED,
};

/** A pt-BR sentence for a refused PDF upload: 413, 400, 429 and 409 each have their own. */
export function pdfErrorMessage(error: unknown): string {
  const code = readApiError(error)?.code;
  return (code && PDF_MESSAGES[code]) || PDF_ERROR;
}

const KB = 1024;
const MB = KB * 1024;

/** `1200` as `1 KB`, `2500000` as `2,4 MB`. */
export function formatFileSize(bytes: number): string {
  const format = (value: number, unit: string) =>
    `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(value)} ${unit}`;
  return bytes >= MB ? format(bytes / MB, 'MB') : format(Math.max(1, Math.round(bytes / KB)), 'KB');
}

/** The API route that streams a training's PDF (same origin, session cookie). */
export function trainingPdfUrl(trainingId: string): string {
  return client.buildUrl({ url: '/api/trainings/{id}/pdf', path: { id: trainingId } });
}

export const BACK_TO_TRAININGS = { to: '/treinos', label: 'Voltar aos treinos' };
