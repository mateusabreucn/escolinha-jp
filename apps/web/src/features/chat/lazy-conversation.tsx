import { lazy } from 'react';
import { RetryNote } from '@/features/groups/ui-parts';

/** Without it the error would take the whole page down. A page that loads again finds the file. */
function NotLoaded() {
  return (
    <div className="p-4">
      <RetryNote
        message="Não foi possível abrir a conversa."
        onRetry={() => window.location.reload()}
      />
    </div>
  );
}

/** The code of a conversation comes when the chat is first opened: most visits never open one. */
export const loadConversation = () =>
  import('./conversation')
    .then((module) => ({ default: module.Conversation }))
    .catch(() => ({ default: NotLoaded }));

export const Conversation = lazy(loadConversation);
