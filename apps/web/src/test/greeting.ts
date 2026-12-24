import { GREETINGS, greetingText } from '@/pages/home-greeting';

/**
 * The accessible name of the home's `h1` for someone: the greeting is random, so a test that only
 * needs to know that the home is on screen asks for any of them.
 *
 * ```ts
 * await screen.findByRole('heading', { level: 1, name: anyGreeting });
 * ```
 */
export function anyGreeting(name: string): boolean {
  const [, firstName = null] = /, ([^?]+)\??$/.exec(name) ?? [];
  return GREETINGS.some((greeting) => greetingText(greeting, firstName) === name);
}
