import type { Db } from '../../db/client.js';
import { emailOutbox } from '../../db/schema/index.js';
import type { EmailPayloads, EmailTemplate } from './email.templates.js';

/** What a caller can pass as `tx`: the database or a transaction opened with `db.transaction`. */
export type EmailExecutor = Pick<Db, 'insert'>;

/** One email: a template and the payload that template takes. */
export type QueueEmailInput = {
  [T in EmailTemplate]: {
    /** Recipient address. */
    to: string;
    template: T;
    /**
     * For `invite` and `password_reset` it holds the raw token; the worker removes it once the
     * email is delivered, suppressed or failed for good.
     */
    payload: EmailPayloads[T];
  };
}[EmailTemplate];

/**
 * Adds an email to the outbox. Pass the transaction that makes the change (a created invite, a
 * reset token), so a rollback removes the email too. The worker sends it later.
 */
export async function queueEmail(tx: EmailExecutor, input: QueueEmailInput): Promise<void> {
  await tx.insert(emailOutbox).values({
    toEmail: input.to,
    template: input.template,
    payload: input.payload,
  });
}
