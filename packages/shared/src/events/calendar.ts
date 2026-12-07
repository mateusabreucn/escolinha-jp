/**
 * The two ways an event reaches a calendar (M7-D13). Neither takes a description or participant
 * data: only the fields below are ever read.
 */
import type { Instant } from './days.js';

export interface CalendarEvent {
  id: string;
  title: string;
  startsAt: Instant;
  endsAt: Instant;
  location?: string | null;
  city?: string | null;
  state?: string | null;
  /** The event's page in the panel. */
  url: string;
  updatedAt: Instant;
  cancelled: boolean;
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

// Control characters that are neither a tab nor a line break.
const CONTROLS = /(?![\t\r\n])\p{Cc}/gu;

/** A TEXT value of RFC 5545 §3.3.11. No input can end its line. */
const text = (value: string) =>
  value
    .replace(CONTROLS, '')
    .replace(/[\\;,]/g, '\\$&')
    .replace(/\r\n|\r|\n/g, '\\n');

/** A URI value is not escaped, so every control character goes, line breaks included. */
const uri = (value: string) => value.replace(/\p{Cc}/gu, '');

const MAX_LINE_OCTETS = 75;

function utf8Length(character: string): number {
  const code = character.codePointAt(0) ?? 0;
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  return code < 0x10000 ? 3 : 4;
}

/** Folds a content line (§3.1) at 75 octets, never inside a character. */
function fold(line: string): string {
  let folded = '';
  let octets = 0;
  for (const character of line) {
    const length = utf8Length(character);
    if (octets + length > MAX_LINE_OCTETS) {
      folded += '\r\n ';
      octets = 1; // the leading space counts
    }
    folded += character;
    octets += length;
  }
  return folded;
}

function vevent(event: CalendarEvent): string[] {
  const place = eventPlace(event);
  const updated = utc(event.updatedAt);
  return [
    'BEGIN:VEVENT',
    `UID:${uri(event.id)}@escolinha-jp`,
    // Required by RFC 5545; without a METHOD it is the last revision of the event.
    `DTSTAMP:${updated}`,
    `DTSTART:${utc(event.startsAt)}`,
    `DTEND:${utc(event.endsAt)}`,
    `SUMMARY:${text(event.title)}`,
    ...(place ? [`LOCATION:${text(place)}`] : []),
    `URL:${uri(event.url)}`,
    `STATUS:${event.cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    `LAST-MODIFIED:${updated}`,
    'END:VEVENT',
  ];
}

/**
 * The calendar feed as `text/calendar`. Which events go in (open ones, from 30 days ago to 365
 * ahead) is the caller's query.
 */
export function buildEventsIcs(events: readonly CalendarEvent[]): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Escolinha JP//Agenda//PT-BR',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:Escolinha JP',
    ...events.flatMap(vevent),
    'END:VCALENDAR',
  ];
  return lines.map((line) => `${fold(line)}\r\n`).join('');
}
