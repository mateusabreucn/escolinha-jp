import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { client } from '@escolinha/api-client';
import { IDBFactory } from 'fake-indexeddb';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import { toast } from '@/components/ui/sonner';
import { server } from './msw-server';

beforeAll(() => {
  client.setConfig({ baseUrl: 'http://localhost' });
  // jsdom has no layout, so it does not implement `scrollIntoView`.
  Element.prototype.scrollIntoView = () => undefined;
  // Nor pointer capture, which Radix's Select checks on the pointer events of its list.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  // Nor `ResizeObserver`, which Radix's checkbox uses to size its hidden form input.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  server.listen({ onUnhandledFrame: 'error' });
});
// jsdom has no IndexedDB: every test starts with an empty fake one (the offline roll call).
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => {
  // Sonner keeps its toasts in a module-level store: forget them so the next test starts clean.
  toast.dismiss();
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());
