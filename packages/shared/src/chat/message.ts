import { z } from 'zod';
import { requiredText } from '../trainings/content.js';

/** Most characters of a chat message, after trimming (DEV-351). */
export const CHAT_MESSAGE_MAX_LENGTH = 2000;

/**
 * The body of a chat message: plain text. `clientId` is a uuid the sender generates once per
 * message and sends again on a retry, so the same send twice stores one message.
 */
export const chatMessageBodySchema = z.object({
  clientId: z.uuid(),
  body: requiredText(CHAT_MESSAGE_MAX_LENGTH),
});
export type ChatMessageBody = z.infer<typeof chatMessageBodySchema>;
