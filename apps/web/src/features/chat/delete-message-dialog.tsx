import { deleteApiChatConversationsByAthleteIdMessagesByMessageId } from '@escolinha/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { messageForError, readApiError } from '@/features/auth/api-error';
import { FormError } from '@/features/groups/ui-parts';
import { updateTimeline } from './use-timeline';

/** Asks before a message goes. The API answers with nothing, so the item is changed here at once. */
export function DeleteMessageDialog({
  athleteId,
  messageId,
  onClose,
}: {
  athleteId: string;
  messageId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: async () => {
      try {
        await deleteApiChatConversationsByAthleteIdMessagesByMessageId({
          path: { athleteId, messageId },
          throwOnError: true,
        });
      } catch (error) {
        // Someone else deleted it first: that is what was asked for.
        if (readApiError(error)?.code !== 'message_deleted') throw error;
      }
      const deletedAt = new Date().toISOString();
      await updateTimeline(queryClient, athleteId, (items) =>
        items.map((item) =>
          item.type === 'message' && item.id === messageId
            ? { ...item, body: null, deletedAt: item.deletedAt ?? deletedAt, canDelete: false }
            : item,
        ),
      );
    },
    onSuccess: onClose,
  });

  return (
    <Dialog title="Excluir esta mensagem?" role="alertdialog" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">
          A mensagem sai da conversa e no lugar aparece “Mensagem apagada”. Isso não poderá ser
          desfeito.
        </p>
        {remove.isError && (
          <FormError>
            {messageForError(
              remove.error,
              ['message_not_author', 'message_not_found'],
              'Não foi possível excluir a mensagem. Tente novamente.',
            )}
          </FormError>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            variant="danger"
            loading={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Excluir
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
