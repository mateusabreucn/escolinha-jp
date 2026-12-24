import type { CurrentUser } from '@escolinha/api-client';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { renderRoutesAsInProduction } from '@/features/my-area/production-client';
import { mockSession } from '@/test/api-mocks';

/** The window as wide as a computer: `useIsWide` answers true for every breakpoint. */
export function stubWide() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: !query.includes('reduce'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

export const launcher = () => screen.findByRole('button', { name: /^Conversas/ });
export const chat = () => screen.getByRole('dialog', { name: /Conversa/ });
export const inChat = () => within(chat());
/** The visible items of the open conversation, oldest first. */
export const timelineItems = () =>
  within(inChat().getByRole('list', { name: 'Conversa' })).getAllByRole('listitem');

/** Signs in, opens `path` as in production and presses the chat button. */
export async function openChat(user: CurrentUser, path = '/minha-conta') {
  mockSession(user);
  const events = userEvent.setup({
    advanceTimers: (ms) => {
      if (vi.isFakeTimers()) vi.advanceTimersByTime(ms);
    },
  });
  const app = renderRoutesAsInProduction(path);
  await events.click(await launcher());
  await screen.findByRole('dialog', { name: /Conversa/ });
  return { ...app, events };
}

export const field = () => inChat().findByRole('textbox', { name: 'Mensagem' });
