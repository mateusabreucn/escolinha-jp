import { describe, expect, it } from 'vitest';
import { buildCalendar, type IcsEvent } from './calendar.ics.js';

const OPTIONS = { appUrl: 'https://app.example.org', now: new Date('2026-12-08T15:00:00Z') };
const ID = '11111111-1111-4111-8111-111111111111';

const event = (values: Partial<IcsEvent> = {}): IcsEvent => ({
  id: ID,
  title: 'Festival de Natal',
  startsAt: new Date('2026-12-12T11:00:00.000Z'),
  endsAt: new Date('2026-12-12T15:30:45.123Z'),
  locationText: 'Pista Municipal',
  city: 'Rio Verde',
  state: 'GO',
  cancelledAt: null,
  updatedAt: new Date('2026-12-01T09:08:07.000Z'),
  ...values,
});

const build = (values: Partial<IcsEvent> = {}) => buildCalendar([event(values)], OPTIONS);
/** The content lines after RFC 5545 unfolding. */
const unfolded = (ics: string) => ics.replace(/\r\n /g, '').split('\r\n').filter(Boolean);
const lineOf = (ics: string, name: string) =>
  unfolded(ics).find((line) => line.startsWith(`${name}:`));

describe('buildCalendar (M7-D13)', () => {
  it('writes one VEVENT with exactly the fields of the spec', () => {
    expect(unfolded(build())).toEqual([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Escolinha JP//Agenda//PT-BR',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:Escolinha JP',
      'BEGIN:VEVENT',
      `UID:${ID}@escolinha-jp`,
      'DTSTAMP:20261208T150000Z',
      'DTSTART:20261212T110000Z',
      'DTEND:20261212T153045Z',
      'SUMMARY:Festival de Natal',
      'LOCATION:Pista Municipal\\, Rio Verde\\, GO',
      `URL:https://app.example.org/eventos/${ID}`,
      'STATUS:CONFIRMED',
      'LAST-MODIFIED:20261201T090807Z',
      'END:VEVENT',
      'END:VCALENDAR',
    ]);
  });

  it('ends every line with CRLF', () => {
    const ics = build();
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });

  it('marks a cancelled event STATUS:CANCELLED', () => {
    expect(lineOf(build({ cancelledAt: new Date() }), 'STATUS')).toBe('STATUS:CANCELLED');
  });

  it('keeps only the parts of the location that are filled, or no LOCATION', () => {
    expect(lineOf(build({ locationText: null, state: '' }), 'LOCATION')).toBe('LOCATION:Rio Verde');
    const none = build({ locationText: '  ', city: null, state: null });
    expect(none).toContain('BEGIN:VEVENT');
    expect(none).not.toContain('LOCATION');
  });

  it('escapes backslash, semicolon, comma and every line break in text', () => {
    expect(lineOf(build({ title: 'a\\b;c,d\r\ne\nf\rg' }), 'SUMMARY')).toBe(
      'SUMMARY:a\\\\b\\;c\\,d\\ne\\nf\\ng',
    );
  });

  it('lets no title or location add a line or a component', () => {
    const attack = 'x\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nATTENDEE:mailto:a@b.c';
    const ics = build({ title: attack, locationText: attack, city: attack, state: '\r\n' });
    expect(unfolded(ics)).toHaveLength(18);
    expect(unfolded(ics).filter((line) => line === 'BEGIN:VEVENT')).toHaveLength(1);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });

  it('drops the other control characters', () => {
    expect(lineOf(build({ title: 'a\u0000b\u000bc\u007fd\te' }), 'SUMMARY')).toBe(
      'SUMMARY:abcd\te',
    );
  });

  it('folds lines at 75 octets without splitting a character', () => {
    const title = `${'á'.repeat(80)} ${'🏃'.repeat(40)} ${'a'.repeat(200)}`;
    const ics = build({ title });
    const lines = ics.split('\r\n');
    for (const line of lines) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    expect(lines.some((line) => line.startsWith(' '))).toBe(true);
    // A split UTF-8 sequence or surrogate pair would not survive this round trip.
    expect(Buffer.from(ics, 'utf8').toString('utf8')).toBe(ics);
    expect(lines.every((line) => line === Buffer.from(line, 'utf8').toString('utf8'))).toBe(true);
    expect(lineOf(ics, 'SUMMARY')).toBe(`SUMMARY:${title}`);
  });

  it('writes a valid empty calendar', () => {
    const ics = buildCalendar([], OPTIONS);
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics).not.toContain('VEVENT');
  });
});
