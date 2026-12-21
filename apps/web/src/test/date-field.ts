import { screen, waitFor, within } from '@testing-library/react';
import { expect } from 'vitest';

// The calendar's code is loaded when a field first needs it. Load it here, while the test file is
// collected, so the first test that opens a calendar is not timed on a cold import (slow when many
// test files run at once).
await import('@/components/ui/calendar');

/** The part of a `userEvent` that these helpers use. */
interface Actor {
  click: (element: Element) => Promise<unknown>;
  keyboard: (input: string) => Promise<unknown>;
}

/** What a `DateField` shows for a `YYYY-MM-DD` day: `2026-12-02` as `02/12/2026`. */
export function shown(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

/** A day as the calendar names it, without the weekday: `2026-12-02` as `2 de dezembro de 2026`. */
export function dayName(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/**
 * The first and the last day that the calendar of a `DateField` lets the user pick in the month it
 * opens on, not counting the days of the neighbour months (what `min` and `max` allow), named like `dayName`. Opens the calendar, reads it and
 * closes it again with Escape.
 */
export async function enabledRange(user: Actor, field: HTMLElement): Promise<[string, string]> {
  const button = within(field.parentElement as HTMLElement).getByRole('button', {
    name: 'Abrir calendário',
  });
  await user.click(button);
  // The calendar's code loads the first time one opens: allow for a cold start.
  const grid = await screen.findByRole('grid', {}, { timeout: 5000 });
  const names = within(grid)
    .getAllByRole('button')
    .filter((day) => !day.hasAttribute('disabled') && !day.closest('[data-outside]'))
    .map((day) =>
      (day.getAttribute('aria-label') ?? '')
        .replace(/^hoje, /, '')
        .replace(/^[^,]+, /, '')
        .replace(/, selecionado$/, ''),
    );
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('grid')).not.toBeInTheDocument());
  return [names[0] ?? '', names.at(-1) ?? ''];
}
