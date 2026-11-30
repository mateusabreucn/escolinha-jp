/** M4-D3: what the public form accepts as documents. The API checks the content again. */

const MB = 1024 * 1024;

export const MAX_ENROLLMENT_FILES = 6;
export const MAX_FILE_BYTES = 10 * MB;
export const MAX_TOTAL_BYTES = 30 * MB;

/** What the file picker offers; the declared type is only a first filter, the API reads the content. */
export const ACCEPTED_DOCUMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
export const ACCEPT_ATTRIBUTE = ACCEPTED_DOCUMENT_TYPES.join(',');

/** A file the family picked, and the document type it answers. */
export interface AttachedFile {
  id: string;
  documentTypeId: string;
  file: File;
}

/** Why one file can't be sent, in pt-BR, or `null` when it can. */
export function fileProblem(file: File): string | null {
  if (!ACCEPTED_DOCUMENT_TYPES.includes(file.type)) {
    return `${file.name}: envie um arquivo PDF, JPEG, PNG ou WEBP.`;
  }
  if (file.size > MAX_FILE_BYTES) {
    return `${file.name}: o arquivo passa do limite de ${MAX_FILE_BYTES / MB} MB.`;
  }
  return null;
}

/** Why the set of files can't be sent, in pt-BR, or `null` when it can. */
export function attachmentsProblem(attached: readonly AttachedFile[]): string | null {
  if (attached.length > MAX_ENROLLMENT_FILES) {
    return `Envie no máximo ${MAX_ENROLLMENT_FILES} arquivos.`;
  }
  const total = attached.reduce((sum, item) => sum + item.file.size, 0);
  if (total > MAX_TOTAL_BYTES) {
    return `Os arquivos passam do limite de ${MAX_TOTAL_BYTES / MB} MB no total.`;
  }
  return null;
}

/** "2,5 MB" or "340 KB", for the list of picked files. */
export function formatFileSize(bytes: number): string {
  if (bytes >= MB)
    return `${(bytes / MB).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('pt-BR')} KB`;
}
