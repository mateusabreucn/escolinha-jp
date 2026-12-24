import { describe, expect, it } from 'vitest';
import { GREETINGS, greetingText, greetingsAt, pickGreeting, visitGreeting } from './home-greeting';

/** 2026-12-21 is a Monday. The hour is the one on a wall clock in Rio Verde (UTC-3). */
const at = (day: number, hour: number, minute = 30) =>
  new Date(Date.UTC(2026, 11, 20 + day, hour + 3, minute));
const [MONDAY, TUESDAY, WEDNESDAY, THURSDAY, FRIDAY, SATURDAY, SUNDAY] = [1, 2, 3, 4, 5, 6, 7];

const DAYS = [MONDAY, TUESDAY, WEDNESDAY, THURSDAY, FRIDAY, SATURDAY, SUNDAY] as number[];
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/** Every greeting that can come up at that moment. */
const possible = (now: Date, name: string | null = null) =>
  greetingsAt(now).map((greeting) => greetingText(greeting, name));

describe('greetings', () => {
  it('is a fixed list of about 25, all of which come up at some moment of the week', () => {
    expect(GREETINGS.length).toBeGreaterThanOrEqual(23);
    expect(GREETINGS.length).toBeLessThanOrEqual(28);
    expect(new Set(GREETINGS.map(({ text }) => text)).size).toBe(GREETINGS.length);
    const seen = new Set(
      DAYS.flatMap((day) => HOURS.flatMap((hour) => greetingsAt(at(day, hour)))),
    );
    expect(GREETINGS.filter((greeting) => !seen.has(greeting))).toEqual([]);
  });

  it('has a choice at every hour of every day', () => {
    for (const day of DAYS) {
      for (const hour of HOURS) {
        expect(greetingsAt(at(day, hour)).length, `day ${day}, ${hour}h`).toBeGreaterThan(2);
      }
    }
  });

  it.each([
    [0, ['Boa madrugada', 'Ainda por aqui?'], ['Bom dia', 'Boa noite', 'Já de pé?']],
    [3, ['Boa madrugada', 'Ainda por aqui?'], ['Bom dia', 'Já de pé?']],
    [4, ['Já de pé?', 'O dia começa cedo'], ['Ainda por aqui?', 'Boa noite']],
    [5, ['Já de pé?', 'Bom dia'], ['Boa tarde', 'Ainda por aqui?']],
    [6, ['Bom dia', 'Uma ótima manhã'], ['Já de pé?', 'Boa tarde']],
    [11, ['Bom dia', 'Uma ótima manhã'], ['Boa tarde', 'O dia começa cedo']],
    [12, ['Boa tarde', 'Uma ótima tarde'], ['Bom dia', 'Boa noite']],
    [17, ['Boa tarde', 'Uma ótima tarde'], ['Boa noite']],
    [18, ['Boa noite', 'Uma ótima noite'], ['Boa tarde', 'Ainda por aqui?']],
    [22, ['Boa noite', 'Ainda por aqui?'], ['Boa tarde', 'Boa madrugada']],
  ])('at %ih may say %j and never %j', (hour, said, never) => {
    // A Tuesday, the plainest day of the week.
    const phrases = possible(at(TUESDAY, hour));
    for (const phrase of said) expect(phrases).toContain(phrase);
    for (const phrase of never) expect(phrases).not.toContain(phrase);
  });

  it.each([
    [MONDAY, ['Boa segunda', 'Boa semana']],
    [TUESDAY, ['Boa terça']],
    [WEDNESDAY, ['Boa quarta', 'Metade da semana já foi']],
    [THURSDAY, ['Boa quinta', 'A sexta está chegando']],
    [FRIDAY, ['Boa sexta', 'A sexta chegou']],
    [SATURDAY, ['Bom sábado', 'Bom fim de semana']],
    [SUNDAY, ['Bom domingo', 'Bom fim de semana']],
  ])('on day %i of the week has its own greetings, which no other day uses', (day, own) => {
    const today = possible(at(day, 10));
    for (const phrase of own) expect(today).toContain(phrase);
    for (const other of DAYS.filter((candidate) => candidate !== day)) {
      const weekend = [day, other].every((one) => one === SATURDAY || one === SUNDAY);
      const phrases = possible(at(other, 10));
      for (const phrase of own) {
        if (weekend && phrase === 'Bom fim de semana') continue;
        expect(phrases).not.toContain(phrase);
      }
    }
  });

  it('goes by the clock of Rio Verde, whatever the time zone of the device', () => {
    // 01:30 on Saturday in UTC is still Friday night in Rio Verde.
    const fridayNight = possible(new Date('2026-12-26T01:30:00Z'));
    expect(fridayNight).toContain('Boa noite');
    expect(fridayNight).not.toContain('Bom sábado');
    expect(possible(new Date('2026-12-21T02:30:00Z'))).not.toContain('Boa segunda');
  });
});

describe('greetingText', () => {
  it('puts the name after a comma, inside a question', () => {
    const [plain, question] = ['Bom dia', 'Já de pé?'].map((text) =>
      GREETINGS.find((greeting) => greeting.text === text)!,
    );
    expect(greetingText(plain!, 'Mateus')).toBe('Bom dia, Mateus');
    expect(greetingText(question!, 'Mateus')).toBe('Já de pé, Mateus?');
  });

  it.each([null, '', '   '])('reads well without a name (%j)', (name) => {
    for (const greeting of GREETINGS) expect(greetingText(greeting, name)).toBe(greeting.text);
  });

  it('has no full stop, and nothing that assumes gender, role or training', () => {
    for (const greeting of GREETINGS) {
      for (const phrase of [greetingText(greeting, null), greetingText(greeting, 'Ana')]) {
        expect(phrase).not.toContain('.');
        expect(phrase).toMatch(/^[A-ZÀ-Ú][^!]*[^\s,]$/);
        expect(phrase).not.toMatch(
          /madrugador|bem-vind|trein|atleta|professor|respons[aá]vel|equipe|pront[oa]|corr/i,
        );
      }
    }
  });
});

describe('pickGreeting', () => {
  it('is decided by the date and the random source alone', () => {
    const now = at(MONDAY, 9);
    const options = greetingsAt(now);
    options.forEach((option, index) => {
      expect(pickGreeting(now, () => index / options.length)).toBe(option);
    });
    expect(pickGreeting(now, () => 0.999999)).toBe(options.at(-1));
  });
});

describe('visitGreeting', () => {
  const first = () => 0;
  const last = () => 0.999999;

  it('keeps the greeting of the visit, whatever the random source says later', () => {
    const now = at(MONDAY, 9);
    const greeting = visitGreeting('visit-a', now, first);
    expect(visitGreeting('visit-a', now, last)).toBe(greeting);
    expect(visitGreeting('visit-a', at(MONDAY, 10), last)).toBe(greeting);
  });

  it('picks another only when the first stopped being true', () => {
    const morning = visitGreeting('visit-b', at(MONDAY, 9), (): number => {
      const options = greetingsAt(at(MONDAY, 9));
      return options.findIndex(({ text }) => text === 'Bom dia') / options.length;
    });
    expect(morning.text).toBe('Bom dia');
    const afternoon = visitGreeting('visit-b', at(MONDAY, 15), first);
    expect(greetingsAt(at(MONDAY, 15))).toContain(afternoon);
  });

  it('starts again for the next person on the same screen', () => {
    const now = at(MONDAY, 9);
    expect(visitGreeting('visit-c', now, first)).not.toBe(visitGreeting('visit-d', now, last));
  });
});
