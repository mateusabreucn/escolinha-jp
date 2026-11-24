import { describe, expect, it, vi } from 'vitest';
import { createLogDriver, createResendDriver, type EmailMessage } from './email.drivers.js';

const message: EmailMessage = {
  id: '5d3f0c0e-1111-4111-8111-000000000001',
  to: 'maria@example.org',
  template: 'invite',
  subject: 'Assunto',
  html: '<p>link https://app.example.org/convite#token=SECRETTOKEN</p>',
  text: 'link https://app.example.org/convite#token=SECRETTOKEN',
};

describe('createResendDriver', () => {
  const options = { apiKey: 're_key_123', from: 'Escolinha JP <no@example.org>' };

  it('posts the email to the Resend API with the key and an idempotency key', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"id":"x"}'));
    await createResendDriver({ ...options, fetch: fetchFn }).send(message);
    const [url, init] = fetchFn.mock.calls[0]!;
    const headers = init?.headers as Record<string, string>;
    expect(url).toBe('https://api.resend.com/emails');
    expect(init?.method).toBe('POST');
    expect(headers.Authorization).toBe('Bearer re_key_123');
    expect(headers['Idempotency-Key']).toBe(message.id);
    expect(JSON.parse(init?.body as string)).toEqual({
      from: options.from,
      to: [message.to],
      subject: message.subject,
      html: message.html,
      text: message.text,
    });
  });

  it('throws with the status and the provider message on a non-2xx answer, never the key', async () => {
    const body = JSON.stringify({ name: 'validation_error', message: 'Invalid `to` field.' });
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status: 422 }));
    const attempt = createResendDriver({ ...options, fetch: fetchFn }).send(message);
    await expect(attempt).rejects.toThrow(/422.*Invalid `to` field/);
    await expect(attempt).rejects.not.toThrow(/re_key_123/);
  });

  it('throws on a network failure without leaking the key', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed'));
    const attempt = createResendDriver({ ...options, fetch: fetchFn }).send(message);
    await expect(attempt).rejects.toThrow(/fetch failed/);
    await expect(attempt).rejects.not.toThrow(/re_key_123/);
  });
});

describe('createLogDriver', () => {
  it('logs the recipient, template and subject, and never the token', async () => {
    const info = vi.fn();
    await createLogDriver({ info }).send(message);
    expect(info).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(info.mock.calls);
    expect(logged).toContain('maria@example.org');
    expect(logged).toContain('invite');
    expect(logged).toContain('Assunto');
    expect(logged).not.toContain('SECRETTOKEN');
  });
});
