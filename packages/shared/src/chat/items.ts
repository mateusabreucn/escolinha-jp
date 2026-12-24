/**
 * What an athlete's conversation shows (DEV-351), the `type` of each timeline item: a free
 * message, a training assigned to the athlete, the athlete's answer to one, and a comment under
 * an answer. Only messages belong to the chat; the rest is read from the trainings.
 */
export const CHAT_ITEM_TYPES = [
  'message',
  'training_assigned',
  'answer_sent',
  'training_comment',
] as const;
export type ChatItemType = (typeof CHAT_ITEM_TYPES)[number];
