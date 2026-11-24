import type { AppConfig } from '../../config/env.js';

/** A fully rendered email, ready for a driver. `id` is the outbox row id. */
export interface EmailMessage {
  id: string;
  to: string;
  template: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailDriver {
  /** Resolves when the email was handed over; rejects (with a message free of secrets) otherwise. */
  send(message: EmailMessage): Promise<void>;
}

/** The part of a Fastify logger the log driver needs. */
export interface EmailLogSink {
  info(data: object, message: string): void;
}

const resendEndpoint = 'https://api.resend.com/emails';

export interface ResendDriverOptions {
  apiKey: string;
  from: string;
  fetch?: typeof fetch;
}

/** Sends through the Resend HTTP API. The row id is the idempotency key, so a retry never double-sends. */
export function createResendDriver({
  apiKey,
  from,
  fetch: fetchFn = fetch,
}: ResendDriverOptions): EmailDriver {
  return {
    async send(message) {
      const response = await fetchFn(resendEndpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': message.id,
        },
        body: JSON.stringify({
          from,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) return;
      throw new Error(`Resend answered ${response.status}: ${await providerMessage(response)}`);
    },
  };
}

async function providerMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: unknown };
    if (typeof body.message === 'string') return body.message.slice(0, 300);
  } catch {
    // The body was not JSON; the status alone is enough.
  }
  return 'no details';
}

/** Development and test: logs who, which template and the subject. Never the body, so never the token. */
export function createLogDriver(logger: EmailLogSink): EmailDriver {
  return {
    send(message) {
      logger.info(
        { to: message.to, template: message.template, subject: message.subject },
        'email (log driver)',
      );
      return Promise.resolve();
    },
  };
}

export function createEmailDriver(
  config: Pick<AppConfig, 'emailDriver' | 'resendApiKey' | 'emailFrom'>,
  logger: EmailLogSink,
): EmailDriver {
  if (config.emailDriver === 'log') return createLogDriver(logger);
  if (config.resendApiKey === null || config.emailFrom === null) {
    throw new Error('The resend driver needs RESEND_API_KEY and EMAIL_FROM');
  }
  return createResendDriver({ apiKey: config.resendApiKey, from: config.emailFrom });
}
