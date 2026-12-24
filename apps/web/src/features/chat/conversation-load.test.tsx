import { screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MARIA, MARIA_ATHLETE, fakeChatApi, mariaUser, message } from './test-fixtures';
import { inChat, openChat, stubWide } from './test-render';

// The file of the conversation is not there: no network, or a new version took its place.
vi.mock('./conversation', () => {
  throw new Error('Failed to fetch dynamically imported module');
});

afterEach(() => vi.unstubAllGlobals());

it('says so in the window when the code of a conversation does not load, and the page goes on', async () => {
  stubWide();
  fakeChatApi(MARIA).add(MARIA_ATHLETE, [message()]);
  await openChat(mariaUser);
  expect(await inChat().findByText('Não foi possível abrir a conversa.')).toBeVisible();
  expect(inChat().getByRole('button', { name: 'Tentar novamente' })).toBeVisible();
  expect(screen.getByRole('heading', { level: 1, name: 'Minha conta' })).toBeVisible();
});
