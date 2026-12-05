/**
 * Server clock minus device clock, from the `Date` header of an answer that came over the
 * network (M6-D7: the server distrusts a `markedAt` more than 2 minutes ahead of it, and raises
 * one before the opening). Only the answers of `POST …/attendance` and `PUT …/records` are
 * measured: writes are never served by the service worker (it caches no `/api` route) nor by the
 * HTTP cache. `Date` has whole seconds, so the middle of that second is taken, and the request's
 * travel time is split in two. `null` when the header is missing or unreadable.
 */
export function clockOffsetFrom(
  response: Response | undefined,
  sentAt: number,
  receivedAt: number,
): number | null {
  const header = response?.headers.get('date');
  if (!header) return null;
  const serverTime = Date.parse(header);
  if (Number.isNaN(serverTime)) return null;
  return Math.round(serverTime + 500 - (sentAt + receivedAt) / 2);
}
