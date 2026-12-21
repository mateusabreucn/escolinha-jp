import { screen, waitFor, within } from '@testing-library/react';
import { expect } from 'vitest';

/** The part of a `userEvent` that these helpers use: a `userEvent.setup()` result or the default export. */
interface Actor {
  click: (element: Element) => Promise<unknown>;
  keyboard: (input: string) => Promise<unknown>;
}

/**
 * Chooses an option of a `Select`, as the native `selectOptions` did for the native one: opens the list
 * and clicks the option whose text or value is `option`. `user` is a `userEvent.setup()` result or
 * the `userEvent` default export.
 */
export async function pick(
  user: Pick<Actor, 'click'>,
  field: HTMLElement,
  option: string,
): Promise<void> {
  await user.click(field);
  const list = await screen.findByRole('listbox');
  // The options may still be loading (a query): the open list fills in as they arrive.
  const match = await waitFor(() => {
    const options = within(list).queryAllByRole('option');
    const found = options.find(
      (item) => item.dataset.value === option || item.textContent === option,
    );
    if (!found) {
      const known = options.map((item) => `${item.dataset.value ?? ''} (${item.textContent})`);
      throw new Error(`No option "${option}" in the list. Options: ${known.join(', ')}`);
    }
    return found;
  });
  await user.click(match);
}

/**
 * Opens the list of a `Select`, runs `check` against it (the options only exist in the page while
 * the list is open, unlike a native select) and closes it again with Escape.
 */
export async function inList<T>(
  user: Actor,
  field: HTMLElement,
  check: (list: HTMLElement) => T | Promise<T>,
): Promise<T> {
  await user.click(field);
  const list = await screen.findByRole('listbox');
  try {
    return await check(list);
  } finally {
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
  }
}

/** The text of every option of a `Select`, in order (opens the list and closes it again). */
export function optionTexts(user: Actor, field: HTMLElement): Promise<(string | null)[]> {
  return inList(user, field, (list) =>
    within(list)
      .getAllByRole('option')
      .map((option) => option.textContent),
  );
}

/**
 * Like `pick`, for a field that may be disabled (for instance by a `<fieldset disabled>` while a
 * form is being sent): a disabled select never opens, so nothing is chosen, as with a native one.
 */
export async function pickIfEnabled(
  user: Pick<Actor, 'click'>,
  field: HTMLElement,
  option: string,
): Promise<void> {
  await user.click(field);
  const list = screen.queryByRole('listbox');
  if (!list) return;
  const match = within(list)
    .getAllByRole('option')
    .find((item) => item.dataset.value === option || item.textContent === option);
  if (!match) throw new Error(`No option "${option}" in the list.`);
  await user.click(match);
}

/** Waits until the option called `name` is in the list of a `Select` (its options come from a query). */
export function loaded(
  user: Actor,
  field: HTMLElement,
  name: string | RegExp,
): Promise<HTMLElement> {
  return inList(user, field, (list) => within(list).findByRole('option', { name }));
}
