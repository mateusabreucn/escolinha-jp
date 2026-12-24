/** A moment on the clock of Rio Verde. `day` is 0 on Sunday. */
interface Moment {
  hour: number;
  day: number;
}

interface Greeting {
  text: string;
  /** When it can come up. */
  when: (moment: Moment) => boolean;
}

const always = () => true;
/** From `start` to the end of `end`, both hours of the same day. */
const hours =
  (start: number, end: number) =>
  ({ hour }: Moment) =>
    hour >= start && hour <= end;
/** The daytime of one day of the week: late at night the clock says more than the calendar. */
const on =
  (weekday: number, start = 5, end = 21) =>
  ({ hour, day }: Moment) =>
    day === weekday && hour >= start && hour <= end;

/**
 * What the home can say. Each one reads well with a first name after it and without one, has no
 * full stop, and assumes nothing about the person: no gender, no role, not that they train.
 */
export const GREETINGS: readonly Greeting[] = [
  { text: 'Olá', when: always },
  { text: 'Oi', when: always },
  { text: 'Que bom ver você', when: always },

  { text: 'Boa madrugada', when: hours(0, 4) },
  { text: 'Já de pé?', when: hours(4, 5) },
  { text: 'O dia começa cedo', when: hours(4, 7) },
  { text: 'Bom dia', when: hours(5, 11) },
  { text: 'Uma ótima manhã', when: hours(6, 11) },
  { text: 'Boa tarde', when: hours(12, 17) },
  { text: 'Uma ótima tarde', when: hours(12, 17) },
  { text: 'Boa noite', when: hours(18, 23) },
  { text: 'Uma ótima noite', when: hours(18, 21) },
  { text: 'Ainda por aqui?', when: ({ hour }) => hour >= 22 || hour <= 3 },

  { text: 'Boa segunda', when: on(1) },
  { text: 'Boa semana', when: on(1) },
  { text: 'Boa terça', when: on(2) },
  { text: 'Boa quarta', when: on(3) },
  { text: 'Metade da semana já foi', when: on(3) },
  { text: 'Boa quinta', when: on(4) },
  { text: 'A sexta está chegando', when: on(4) },
  { text: 'Boa sexta', when: on(5) },
  { text: 'A sexta chegou', when: on(5) },
  { text: 'Bom sábado', when: on(6) },
  { text: 'Bom domingo', when: on(0) },
  { text: 'Bom fim de semana', when: (moment) => on(6)(moment) || on(0)(moment) },
];

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Rio Verde keeps the time of Brasília, whatever the time zone of the device.
const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  weekday: 'short',
  hour: 'numeric',
  hourCycle: 'h23',
});

function momentOf(now: Date): Moment {
  const part = Object.fromEntries(clock.formatToParts(now).map(({ type, value }) => [type, value]));
  return { hour: Number(part.hour), day: DAYS.indexOf(part.weekday ?? '') };
}

/** Every greeting that is true at that moment; never empty. */
export function greetingsAt(now: Date): Greeting[] {
  const moment = momentOf(now);
  return GREETINGS.filter((greeting) => greeting.when(moment));
}

/** `random` returns a number from 0 up to, and not including, 1. */
export function pickGreeting(now: Date, random: () => number): Greeting {
  const options = greetingsAt(now);
  return options[Math.floor(random() * options.length)]!;
}

/** "Bom dia, Ana", "Já de pé, Ana?", or the greeting alone when there is no name. */
export function greetingText({ text }: Greeting, firstName: string | null | undefined): string {
  const name = firstName?.trim();
  if (!name) return text;
  return text.endsWith('?') ? `${text.slice(0, -1)}, ${name}?` : `${text}, ${name}`;
}

let visit: { userId: string | null; greeting: Greeting } | null = null;

/**
 * The greeting of this visit: drawn once per person and kept until the page is loaded again, so
 * going to another screen and back does not change it. Only a greeting that stopped being true
 * ("Bom dia" after noon) is replaced.
 */
export function visitGreeting(
  userId: string | null,
  now: Date = new Date(),
  random: () => number = Math.random,
): Greeting {
  if (visit?.userId !== userId || !greetingsAt(now).includes(visit.greeting)) {
    visit = { userId, greeting: pickGreeting(now, random) };
  }
  return visit.greeting;
}
