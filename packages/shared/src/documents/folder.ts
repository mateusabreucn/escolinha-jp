import type { DocumentStatus } from '../athletes/labels.js';

/**
 * What the digital folder shows for one document type (M4-16): the stored status of the latest
 * version, `missing` when no version was sent, and `expired` for an approved version whose
 * `expires_at` is before today. Only `pending`, `approved` and `resubmit_requested` are stored.
 */
export const DOCUMENT_FOLDER_STATUSES = [
  'missing',
  'pending',
  'approved',
  'expired',
  'resubmit_requested',
] as const;
export type DocumentFolderStatus = (typeof DOCUMENT_FOLDER_STATUSES)[number];

export const documentFolderStatusLabels: Record<DocumentFolderStatus, string> = {
  missing: 'Não enviado',
  pending: 'Aguardando análise',
  approved: 'Aprovado',
  expired: 'Vencido',
  resubmit_requested: 'Reenvio solicitado',
};

/** The part of a version the folder status needs. `expiresAt` is `YYYY-MM-DD` or null. */
export interface DocumentVersionState {
  status: DocumentStatus;
  expiresAt: string | null;
}

/**
 * The folder status of a type from its latest version, `today` being the calendar day in Rio
 * Verde (`YYYY-MM-DD`). A document is still valid on its expiry day.
 */
export function documentFolderStatus(
  latest: DocumentVersionState | null,
  today: string,
): DocumentFolderStatus {
  if (latest === null) return 'missing';
  if (latest.status === 'approved' && latest.expiresAt !== null && latest.expiresAt < today) {
    return 'expired';
  }
  return latest.status;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = (value: number, width: number) => String(value).padStart(width, '0');

/**
 * The expiry of a document approved on `approvedOn` (`YYYY-MM-DD`): that day plus
 * `validityMonths`, or null when the type never expires. A day the target month lacks moves to
 * its last day (31 January + 1 month = 28 or 29 February).
 */
export function documentExpiry(approvedOn: string, validityMonths: number | null): string | null {
  const match = ISO_DATE.exec(approvedOn);
  const year = Number(match?.[1]);
  const month = Number(match?.[2]);
  const day = Number(match?.[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    !match ||
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Invalid date, expected YYYY-MM-DD: ${approvedOn}`);
  }
  if (validityMonths === null) return null;

  const monthIndex = month - 1 + validityMonths;
  const targetYear = year + Math.floor(monthIndex / 12);
  const targetMonth = (monthIndex % 12) + 1;
  // Day 0 of the next month is the last day of this one.
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  return `${pad(targetYear, 4)}-${pad(targetMonth, 2)}-${pad(Math.min(day, lastDay), 2)}`;
}

/** Whether a type belongs in an athlete's folder: active, and minors-only types only for a minor. */
export function documentTypeApplies(
  type: { active: boolean; minorsOnly: boolean },
  minor: boolean,
): boolean {
  return type.active && (!type.minorsOnly || minor);
}
