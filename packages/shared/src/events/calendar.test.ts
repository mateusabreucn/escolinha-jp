import { describe, expect, it } from 'vitest';
import { buildEventsIcs, eventPlace, googleCalendarUrl, type CalendarEvent } from './calendar.js';

const event: CalendarEvent = {
  id: '0b6c2f1e-8f0a-4a43-9a0e-7d9d3a1c2b11',
  title: 'Troféu Goiás',
  startsAt: '2027-03-10T22:00:00-03:00',
  endsAt: '2027-03-12T18:00:00-03:00',
  location: 'Estádio Mozart',
  city: 'Rio Verde',
  state: 'GO',
  url: 'https://app.example.org/eventos/0b6c2f1e',
  updatedAt: '2027-02-01T12:00:00.500Z',
  cancelled: false,
};

describe('eventPlace', () => {
  it.each([
    [{ location: 'Estádio', city: 'Jataí', state: 'GO' }, 'Estádio, Jataí, GO'],
    [{ location: null, city: 'Jataí', state: null }, 'Jataí'],
    [{ location: ' ', city: '', state: undefined }, ''],
  ])('joins %j', (parts, expected) => {
    expect(eventPlace(parts)).toBe(expected);
  });
});

describe('googleCalendarUrl (M7-D13)', () => {
  const params = (extra: Partial<CalendarEvent> = {}) => {
    const url = new URL(googleCalendarUrl({ ...event, ...extra }));
    expect(url.origin + url.pathname).toBe('https://calendar.google.com/calendar/render');
    return Object.fromEntries(url.searchParams);
  };

  it('sends title, UTC start and end, place and the panel URL, and nothing else', () => {
    const extra = { description: 'segredo', participants: ['Maria'] };
    expect(params(extra as Partial<CalendarEvent>)).toEqual({
      action: 'TEMPLATE',
      text: 'Troféu Goiás',
      dates: '20270311T010000Z/20270312T210000Z',
      location: 'Estádio Mozart, Rio Verde, GO',
      details: 'https://app.example.org/eventos/0b6c2f1e',
      ctz: 'America/Sao_Paulo',
    });
  });

  it('encodes every parameter', () => {
    const title = 'A&B #1 = 100% + "x"?';
    const url = 'https://app.example.org/eventos/1?aba=a&b=2#c';
    const sent = params({ title, url, location: 'Rua 1 & 2', city: null, state: null });
    expect(sent.text).toBe(title);
    expect(sent.details).toBe(url);
    expect(sent.location).toBe('Rua 1 & 2');
    expect(Object.keys(sent)).toHaveLength(6);
  });

  it('leaves the location out when the event has no place', () => {
    expect(params({ location: null, city: null, state: null })).not.toHaveProperty('location');
  });
});

/** Undoes line folding, as a calendar client does. */
const unfold = (ics: string) => ics.replaceAll('\r\n ', '');
const lines = (ics: string) => unfold(ics).split('\r\n').slice(0, -1);
const property = (ics: string, name: string) =>
  lines(ics).find((line) => line.startsWith(`${name}:`));

describe('buildEventsIcs (M7-D13, RFC 5545)', () => {
  it('writes one VEVENT per event with the listed properties only', () => {
    expect(lines(buildEventsIcs([event]))).toEqual([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Escolinha JP//Agenda//PT-BR',
      'CALSCALE:GREGORIAN',
      'X-WR-CALNAME:Escolinha JP',
      'BEGIN:VEVENT',
      'UID:0b6c2f1e-8f0a-4a43-9a0e-7d9d3a1c2b11@escolinha-jp',
      'DTSTAMP:20270201T120000Z',
      'DTSTART:20270311T010000Z',
      'DTEND:20270312T210000Z',
      'SUMMARY:Troféu Goiás',
      'LOCATION:Estádio Mozart\\, Rio Verde\\, GO',
      'URL:https://app.example.org/eventos/0b6c2f1e',
      'STATUS:CONFIRMED',
      'LAST-MODIFIED:20270201T120000Z',
      'END:VEVENT',
      'END:VCALENDAR',
    ]);
  });

  it('never writes a description or participant data, even if given', () => {
    const extra = { ...event, description: 'segredo', participants: ['Maria'] };
    const ics = buildEventsIcs([extra]);
    expect(ics).not.toMatch(/segredo|Maria|DESCRIPTION|ATTENDEE/);
  });

  it('ends every line with CRLF, with no bare CR or LF', () => {
    const ics = buildEventsIcs([event]);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
  });

  it('writes an empty but valid calendar with no events', () => {
    expect(lines(buildEventsIcs([]))).toEqual([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Escolinha JP//Agenda//PT-BR',
      'CALSCALE:GREGORIAN',
      'X-WR-CALNAME:Escolinha JP',
      'END:VCALENDAR',
    ]);
  });

  it('marks a cancelled event STATUS:CANCELLED and keeps its UID', () => {
    const ics = buildEventsIcs([{ ...event, cancelled: true }]);
    expect(property(ics, 'STATUS')).toBe('STATUS:CANCELLED');
    expect(property(ics, 'UID')).toBe(property(buildEventsIcs([event]), 'UID'));
  });

  it.each([
    ['commas', 'Pista, campo', 'Pista\\, campo'],
    ['semicolons', 'Pista; campo', 'Pista\\; campo'],
    ['backslashes', 'A\\B', 'A\\\\B'],
    ['a backslash before a comma', 'A\\,B', 'A\\\\\\,B'],
    ['newlines of every kind', 'a\r\nb\nc\rd', 'a\\nb\\nc\\nd'],
    ['control characters', 'a\u0000b\u0007c\u007Fd', 'abcd'],
  ])('escapes %s', (_name, title, escaped) => {
    expect(property(buildEventsIcs([{ ...event, title }]), 'SUMMARY')).toBe(`SUMMARY:${escaped}`);
  });

  it('does not let a title, location or URL add a property', () => {
    const ics = buildEventsIcs([
      {
        ...event,
        title: 'x\r\nATTENDEE:mailto:a@example.org',
        location: 'y\nEND:VEVENT\nBEGIN:VEVENT',
        url: 'https://app.example.org/\r\nSTATUS:CANCELLED',
      },
    ]);
    const names = lines(ics).map((line) => line.split(':')[0]);
    expect(names.filter((name) => name === 'ATTENDEE')).toEqual([]);
    expect(names.filter((name) => name === 'STATUS')).toHaveLength(1);
    expect(names.filter((name) => name === 'BEGIN')).toHaveLength(2);
    expect(property(ics, 'URL')).toBe('URL:https://app.example.org/STATUS:CANCELLED');
  });

  it.each([
    ['accents', 'Competição de atletismo à noite — '.repeat(6)],
    ['ASCII', 'x'.repeat(300)],
    ['four-byte characters', '🏃'.repeat(60)],
  ])('folds long lines at 75 octets without splitting a character (%s)', (_name, title) => {
    const ics = buildEventsIcs([{ ...event, title }]);
    const encoder = new TextEncoder();
    const physical = ics.split('\r\n').slice(0, -1);
    for (const line of physical) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
      // A split surrogate pair would not survive a UTF-8 round trip.
      expect(new TextDecoder().decode(encoder.encode(line))).toBe(line);
    }
    expect(physical.some((line) => line.startsWith(' '))).toBe(true);
    expect(property(ics, 'SUMMARY')).toBe(`SUMMARY:${title}`);
  });

  it('does not fold a line of exactly 75 octets and folds one of 76', () => {
    const summary = (length: number) =>
      buildEventsIcs([{ ...event, title: 'x'.repeat(length - 'SUMMARY:'.length) }]);
    expect(summary(75)).toContain(`SUMMARY:${'x'.repeat(67)}\r\nLOCATION`);
    expect(summary(76)).toContain(`SUMMARY:${'x'.repeat(67)}\r\n x\r\n`);
  });

  it('leaves LOCATION out when the event has no place', () => {
    const ics = buildEventsIcs([{ ...event, location: null, city: null, state: null }]);
    expect(property(ics, 'LOCATION')).toBeUndefined();
  });
});
