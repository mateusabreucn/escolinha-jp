import { isMonthOpen, monthCloseAt, monthOf } from '@escolinha/shared';
import { HttpError } from '../../http/errors.js';
import type { DbTransaction } from '../auth/auth.repository.js';
import { shareLockOpenReopening } from './attendance.repository.js';

// The month gate of attendance (M6-D11, D12), taken by roll call writes, justifications and the
// event guards (M7-D8, D32). It is always the last lock a transaction takes before its writes.

const MONTH_NAME = new Intl.DateTimeFormat('pt-BR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "novembro de 2026" for `2026-11`. */
function monthLabel(month: string): string {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return MONTH_NAME.format(new Date(Date.UTC(year, number - 1, 1)));
}

export const monthClosed = (month: string) =>
  new HttpError(
    409,
    'attendance_month_closed',
    `A frequência de ${monthLabel(month)} está fechada. Só a gestão pode reabrir o mês.`,
  );

// Month gate (M6-D11, D12)

/** Whether a month (`YYYY-MM`) takes writes now, and the reopening that lets them through. */
export type LockedMonthState = { open: true; reopeningId: string | null } | { open: false };

/**
 * The state of `month` at `now` for a write about to happen. While the month is in its normal
 * window nothing is read (`reopeningId: null`). After it, its reopening nobody closed is
 * share-locked until the write commits, so "Fechar mês" (an update of that row, DEV-192) waits
 * for writes in progress; a reopening past its `closes_at` keeps `closed_at` null and counts as
 * closed (`isMonthOpen`).
 */
export async function lockedMonthState(
  tx: DbTransaction,
  month: string,
  now: Date,
): Promise<LockedMonthState> {
  if (now < monthCloseAt(month)) return { open: true, reopeningId: null };
  const reopening = await shareLockOpenReopening(tx, `${month}-01`);
  if (!reopening || !isMonthOpen(month, now, reopening)) return { open: false };
  return { open: true, reopeningId: reopening.id };
}

/**
 * Refuses a write on a roll call of `date` when its month is closed at `now`. Answers the id of
 * the reopening that lets it through (every write in it is audited, M6-D10), or null while the
 * month is still in its normal window.
 */
export async function ensureMonthOpen(
  tx: DbTransaction,
  date: string,
  now: Date,
): Promise<string | null> {
  const month = monthOf(date);
  const state = await lockedMonthState(tx, month, now);
  if (!state.open) throw monthClosed(month);
  return state.reopeningId;
}
