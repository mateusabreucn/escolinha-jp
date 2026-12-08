/**
 * The ICS feed as text (RFC 5545, M7-D13). Pure: the caller chooses the events. `IcsEvent` is the
 * whole of what a feed entry may be built from, so the description and the people never get here.
 */
export interface IcsEvent {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  locationText: string | null;
  city: string | null;
  state: string | null;
  cancelledAt: Date | null;
  updatedAt: Date;
}

/** RFC 5545 §3.1: a content line is at most 75 octets, without the line break. */
const MAX_LINE_OCTETS = 75;

/** Control characters a TEXT value may not hold (§3.3.11); tab and line breaks are handled apart. */
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** A TEXT value (§3.3.11): no input can end its own line or add a property. */
function text(value: string): string {
  return value
    .replace(CONTROLS, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** `20261212T110000Z`. */
const utc = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, '');

/** Breaks a long line, between characters; each continuation starts with one space. */
function fold(line: string): string {
  let folded = '';
  let octets = 0;
  // `for...of` walks code points, so a multi-byte character or surrogate pair stays whole.
  for (const char of line) {
    const size = Buffer.byteLength(char, 'utf8');
    if (octets + size > MAX_LINE_OCTETS) {
      folded += '\r\n ';
      octets = 1;
    }
    folded += char;
    octets += size;
  }
  return folded;
}

function entry(event: IcsEvent, appUrl: string, now: Date): string[] {
  const location = [event.locationText, event.city, event.state]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(', ');
  return [
    'BEGIN:VEVENT',
    `UID:${event.id}@escolinha-jp`,
    `DTSTAMP:${utc(now)}`,
    `DTSTART:${utc(event.startsAt)}`,
    `DTEND:${utc(event.endsAt)}`,
    `SUMMARY:${text(event.title)}`,
    ...(location ? [`LOCATION:${text(location)}`] : []),
    `URL:${appUrl}/eventos/${event.id}`,
    `STATUS:${event.cancelledAt ? 'CANCELLED' : 'CONFIRMED'}`,
    `LAST-MODIFIED:${utc(event.updatedAt)}`,
    'END:VEVENT',
  ];
}

export function buildCalendar(
  events: IcsEvent[],
  { appUrl, now }: { appUrl: string; now: Date },
): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Escolinha JP//Agenda//PT-BR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Escolinha JP',
    ...events.flatMap((event) => entry(event, appUrl, now)),
    'END:VCALENDAR',
  ];
  return lines.map((line) => `${fold(line)}\r\n`).join('');
}
