import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { client } from '@escolinha/api-client';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { server } from './msw-server';

beforeAll(() => {
  client.setConfig({ baseUrl: 'http://localhost' });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());
