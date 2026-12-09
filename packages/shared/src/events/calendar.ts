/**
 * What the panel hands to "Adicionar ao Google Agenda" (M7-D13). It takes no description or
 * participant data: only the fields below are ever read. The `.ics` feed is built by the API.
 */
import type { Instant } from './days.js';

export interface CalendarEvent {
  title: string;
  startsAt: Instant;
  endsAt: Instant;
  location?: string | null;
  city?: string | null;
  state?: string | null;
  /** The event's page in the panel. */
  url: string;
}

/** "Location, city, UF", leaving out what the event does not have. */
export function eventPlace(parts: Pick<CalendarEvent, 'location' | 'city' | 'state'>): string {
  return [parts.location, parts.city, parts.state]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(', ');
}

/** The UTC form both formats use: `20270310T110000Z`. */
const utc = (instant: Instant) => new Date(instant).toISOString().replace(/[-:]|\.\d{3}/g, '');

/** The link of "Adicionar ao Google Agenda": it pre-fills the form and the user confirms. */
export function googleCalendarUrl(
  event: Pick<
    CalendarEvent,
    'title' | 'startsAt' | 'endsAt' | 'location' | 'city' | 'state' | 'url'
  >,
): string {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${utc(event.startsAt)}/${utc(event.endsAt)}`,
  });
  const place = eventPlace(event);
  if (place) params.set('location', place);
  params.set('details', event.url);
  params.set('ctz', 'America/Sao_Paulo');
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
