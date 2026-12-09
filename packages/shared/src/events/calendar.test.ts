import { describe, expect, it } from 'vitest';
import { eventPlace, googleCalendarUrl, type CalendarEvent } from './calendar.js';

const event: CalendarEvent = {
  title: 'Troféu Goiás',
  startsAt: '2027-03-10T22:00:00-03:00',
  endsAt: '2027-03-12T18:00:00-03:00',
  location: 'Estádio Mozart',
  city: 'Rio Verde',
  state: 'GO',
  url: 'https://app.example.org/eventos/0b6c2f1e',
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
