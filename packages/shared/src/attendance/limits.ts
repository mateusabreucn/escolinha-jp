/** Most characters of a justification's decision note (M6-D14). */
export const MAX_DECISION_NOTE_LENGTH = 500;

/** Most bytes of a justification's attachment: the cap of athlete documents (M6-D14). */
export const JUSTIFICATION_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

/** Types of a justification's attachment, read from the content by the API (M6-D14). */
export const JUSTIFICATION_ATTACHMENT_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
] as const;

/** How many days a reopened month stays open unless "Fechar mês" ends it first (M6-D12). */
export const MONTH_REOPENING_DAYS = 7;
