import { client } from '@escolinha/api-client';

/** The API refuses a document over 10 MB (M4-D5); the panel says so before the upload starts. */
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const ACCEPTED_TYPES = 'application/pdf,image/*';
export const UPLOAD_HINT = 'PDF ou foto (JPEG, PNG ou WEBP), até 10 MB.';
export const TOO_LARGE = 'O arquivo passa de 10 MB. Escolha um arquivo menor.';
export const UPLOAD_ERROR = 'Não foi possível enviar o documento. Tente novamente.';
export const ACTION_ERROR = 'Não foi possível concluir a ação. Tente novamente.';

/** API codes of an upload whose pt-BR `message` is shown as it comes. */
export const UPLOAD_ERROR_CODES = [
  'invalid_document_type',
  'file_too_large',
  'file_type_not_allowed',
  'rate_limited',
  'forbidden',
  'not_found',
];

/** Requirement of a document type, in the words of the foundation. */
export const requirementLabels = {
  enrollment: 'Inscrição',
  competition: 'Competição',
  optional: 'Opcional',
} as const;

/** What the panel tells the reviewer for a 409 of the review routes (the list is refetched). */
export const REVIEW_CONFLICT_MESSAGES: Record<string, string> = {
  not_latest_version:
    'Este documento foi substituído por um envio mais novo. A lista foi atualizada.',
  already_reviewed: 'Este documento já foi analisado. A lista foi atualizada.',
};

/** The API route that serves a version's file (same origin, session cookie, `img-src 'self'`). */
export function documentFileUrl(documentId: string): string {
  return client.buildUrl({ url: '/api/documents/{id}/file', path: { id: documentId } });
}
