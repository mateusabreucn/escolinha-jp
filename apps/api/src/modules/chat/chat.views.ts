import { can, type Actor } from '@escolinha/shared';
import type { ItemRow, MessageRow } from './chat.repository.js';
import type { ChatItem, ChatMessageItem } from './chat.schemas.js';

const iso = (value: string | null) => (value === null ? null : new Date(value).toISOString());

/** A message as `actor` sees it; a deleted one without its body. */
function messageView(
  actor: Actor,
  message: {
    id: string;
    athleteId: string;
    at: string;
    author: { userId: string; name: string };
    body: string | null;
    clientId: string | null;
    deletedAt: string | null;
  },
): ChatMessageItem {
  const deleted = message.deletedAt !== null;
  return {
    type: 'message',
    id: message.id,
    at: message.at,
    author: message.author,
    body: deleted ? null : message.body,
    deletedAt: message.deletedAt,
    clientId: message.author.userId === actor.userId ? message.clientId : null,
    canDelete: can(actor, 'chat.delete', {
      athleteId: message.athleteId,
      message: { authorUserId: message.author.userId, deleted },
    }),
  };
}

/** A message just stored or found again. */
export const messageRowView = (actor: Actor, row: MessageRow): ChatMessageItem =>
  messageView(actor, {
    ...row,
    at: row.createdAt.toISOString(),
    deletedAt: row.deletedAt?.toISOString() ?? null,
  });

/** One timeline item. The query gives every item the columns its type needs. */
export function itemView(actor: Actor, row: ItemRow): ChatItem {
  const { author, assignment } = row;
  const { id } = row.position;
  const at = new Date(row.position.at).toISOString();
  const deletedAt = iso(row.deletedAt);
  switch (row.type) {
    case 'message':
      if (!author) break;
      return messageView(actor, { ...row, id, at, author, deletedAt });
    case 'training_assigned':
      if (!assignment) break;
      return { type: row.type, id, at, assignment };
    case 'answer_sent':
      if (!assignment || row.completed === null) break;
      return {
        type: row.type,
        id,
        at,
        assignment,
        completed: row.completed,
        effort: row.effort,
        canComment: row.canComment,
      };
    case 'training_comment':
      if (!assignment || !author) break;
      return {
        type: row.type,
        id,
        at,
        assignment,
        author,
        body: deletedAt === null ? row.body : null,
        editedAt: iso(row.editedAt),
        deletedAt,
      };
  }
  throw new Error(`chat item ${row.type} loaded without its source`);
}
