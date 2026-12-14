import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createSiteRevalidator,
  NOOP_SITE_REVALIDATOR,
  SITE_REVALIDATE_TIMEOUT_MS,
  type RevalidateLog,
} from './revalidate.js';

interface RecordedRequest {
  method: string | undefined;
  url: string | undefined;
  secretHeader: string | string[] | undefined;
}

interface LogEntry {
  data: object;
  message: string;
}

function captureLog(): { log: RevalidateLog; entries: LogEntry[]; text: () => string } {
  const entries: LogEntry[] = [];
  return {
    log: {
      warn(data, message) {
        entries.push({ data, message });
      },
    },
    entries,
    text: () => JSON.stringify(entries),
  };
}

async function startFakeReceiver(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
): Promise<{ server: Server; url: string; close: () => Promise<void> }> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    server,
    url: `http://127.0.0.1:${port}/api/revalidate`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

async function waitUntil(predicate: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('Timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

describe('createSiteRevalidator (M9-D12)', () => {
  const closers: (() => Promise<void>)[] = [];

  afterEach(async () => {
    while (closers.length > 0) {
      await closers.pop()!();
    }
  });

  it('uses a 3-second default timeout', () => {
    expect(SITE_REVALIDATE_TIMEOUT_MS).toBe(3_000);
  });

  it('does nothing when unconfigured', () => {
    const captured = captureLog();
    const revalidator = createSiteRevalidator({ config: null, log: captured.log });
    expect(revalidator).toBe(NOOP_SITE_REVALIDATOR);
    expect(() => revalidator.notify()).not.toThrow();
    expect(captured.entries).toHaveLength(0);
  });

  it('sends POST with x-revalidate-secret to the configured receiver', async () => {
    const requests: RecordedRequest[] = [];
    const receiver = await startFakeReceiver((req, res) => {
      requests.push({
        method: req.method,
        url: req.url,
        secretHeader: req.headers['x-revalidate-secret'],
      });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ revalidated: true }));
    });
    closers.push(receiver.close);

    const captured = captureLog();
    const secret = 'revalidate-secret-123';
    const revalidator = createSiteRevalidator({
      config: { url: receiver.url, secret },
      log: captured.log,
    });

    revalidator.notify();
    await waitUntil(() => requests.length === 1);

    expect(requests).toEqual([
      {
        method: 'POST',
        url: '/api/revalidate',
        secretHeader: secret,
      },
    ]);
    expect(captured.entries).toHaveLength(0);
  });

  it('logs HTTP 500 without retrying and without leaking the secret', async () => {
    let calls = 0;
    const receiver = await startFakeReceiver((_req, res) => {
      calls += 1;
      res.writeHead(500);
      res.end('boom');
    });
    closers.push(receiver.close);

    const secret = 'header_secret_500';
    const captured = captureLog();
    const revalidator = createSiteRevalidator({
      config: { url: receiver.url, secret },
      log: captured.log,
    });

    revalidator.notify();
    await waitUntil(() => captured.entries.length === 1);
    // Brief settle to verify no retry loop is started.
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(calls).toBe(1);
    expect(captured.entries).toHaveLength(1);
    expect(captured.text()).not.toContain(secret);
  });

  it('does not delay the caller on a hanging receiver, logs on timeout, and does not retry', async () => {
    let calls = 0;
    const receiver = await startFakeReceiver(() => {
      calls += 1;
      // Intentionally never responds.
    });
    closers.push(receiver.close);

    const secret = 'header_secret_timeout';
    const captured = captureLog();
    const revalidator = createSiteRevalidator({
      config: { url: receiver.url, secret },
      log: captured.log,
      timeoutMs: 120,
    });

    const start = Date.now();
    revalidator.notify();
    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(50);

    await waitUntil(() => captured.entries.length === 1, 2_000);
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(calls).toBe(1);
    expect(captured.entries).toHaveLength(1);
    expect(captured.text()).not.toContain(secret);
  });

  it('logs a refused connection without throwing, retrying, or leaking secrets', async () => {
    // Bind then immediately close a port so connecting to it refuses immediately.
    const probe = await startFakeReceiver((_req, res) => res.end());
    const closedUrl = probe.url;
    await probe.close();

    const secret = 'header_secret_refused';
    const captured = captureLog();
    const revalidator = createSiteRevalidator({
      config: { url: closedUrl, secret },
      log: captured.log,
    });

    expect(() => revalidator.notify()).not.toThrow();
    await waitUntil(() => captured.entries.length === 1, 2_000);

    expect(captured.entries).toHaveLength(1);
    expect(captured.text()).not.toContain(secret);
  });

  it('never leaks URL credentials or query tokens when logging a failure', async () => {
    const secret = 'header_secret_creds';
    const captured = captureLog();
    const revalidator = createSiteRevalidator({
      config: {
        url: 'http://user:url_pass_secret@127.0.0.1:1/api/revalidate?token=query_secret',
        secret,
      },
      log: captured.log,
    });

    revalidator.notify();
    await waitUntil(() => captured.entries.length === 1, 2_000);

    expect(captured.entries).toHaveLength(1);
    expect(captured.text()).not.toContain(secret);
    expect(captured.text()).not.toContain('url_pass_secret');
    expect(captured.text()).not.toContain('query_secret');
  });
});
