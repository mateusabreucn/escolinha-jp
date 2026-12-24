import type { ChatAssignmentReference } from '@escolinha/api-client';
import { CHAT_MESSAGE_MAX_LENGTH, MAX_COMMENT_LENGTH } from '@escolinha/shared';
import { Send, X } from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { TEXTAREA_CLASS } from '@/features/trainings/form-parts';
import { cn } from '@/lib/utils';
import { useOnline } from './use-online';

/** What is being written to one athlete: the text, and the training it comments on, if any. */
export interface Draft {
  text: string;
  training: ChatAssignmentReference | null;
}
export const NO_DRAFT: Draft = { text: '', training: null };

const number = new Intl.NumberFormat('pt-BR');

export function Composer({
  draft,
  wide,
  onChange,
  onSend,
}: {
  draft: Draft;
  wide: boolean;
  onChange: (draft: Draft) => void;
  onSend: (draft: Draft) => void;
}) {
  const online = useOnline();
  const field = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();
  const noteId = useId();
  const { text, training } = draft;
  const limit = training ? MAX_COMMENT_LENGTH : CHAT_MESSAGE_MAX_LENGTH;
  const body = text.trim();
  const tooLong = body.length > limit;
  const canSend = online && body !== '' && !tooLong;

  // From `md` whoever opens a conversation goes on typing; on a phone the keyboard waits for a tap.
  useEffect(() => {
    if (wide) field.current?.focus({ preventScroll: true });
  }, [wide]);

  // "Responder" leads to the field, wherever the button was.
  const trainingId = training?.id ?? null;
  const lastTraining = useRef(trainingId);
  useEffect(() => {
    if (lastTraining.current === trainingId) return;
    lastTraining.current = trainingId;
    if (trainingId !== null) field.current?.focus({ preventScroll: true });
  }, [trainingId]);

  // As tall as the text, up to the limit in the class; after that it scrolls.
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = 'auto';
    const border = element.offsetHeight - element.clientHeight;
    if (element.scrollHeight > 0) element.style.height = `${element.scrollHeight + border}px`;
  }, [text]);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!canSend) return;
    onSend({ text: body, training });
    // A press on the button would take the phone's keyboard away between two messages.
    field.current?.focus({ preventScroll: true });
  }

  function onKeyDown(event: KeyboardEvent) {
    // While an accent or a word is being composed, Enter only accepts it.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    if (!wide) return;
    event.preventDefault();
    submit();
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      className="flex shrink-0 flex-col gap-2 border-t border-border bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-3"
    >
      {!online && (
        <p role="status" className="text-sm font-medium">
          Você está sem internet. O texto fica aqui até o sinal voltar.
        </p>
      )}
      {training && (
        <div className="flex items-center gap-2 rounded-md bg-muted pl-3 text-sm">
          <p className="min-w-0 flex-1 truncate">
            Comentário em <span className="font-medium">{training.title}</span>
          </p>
          <Tooltip label="Cancelar comentário" align="end">
            <Button
              type="button"
              variant="ghost"
              aria-label="Cancelar comentário"
              className="min-w-11 px-0 md:min-w-control"
              onClick={() => {
                onChange({ text, training: null });
                field.current?.focus({ preventScroll: true });
              }}
            >
              <X aria-hidden />
            </Button>
          </Tooltip>
        </div>
      )}
      <div className="flex items-end gap-2">
        <label htmlFor={fieldId} className="sr-only">
          {training ? `Comentário em ${training.title}` : 'Mensagem'}
        </label>
        <textarea
          ref={field}
          id={fieldId}
          rows={1}
          value={text}
          placeholder={training ? 'Escreva um comentário' : 'Escreva uma mensagem'}
          enterKeyHint={wide ? 'send' : 'enter'}
          aria-invalid={tooLong || undefined}
          aria-describedby={tooLong ? noteId : undefined}
          onChange={(event) => onChange({ text: event.target.value, training })}
          onKeyDown={onKeyDown}
          className={cn(
            TEXTAREA_CLASS,
            'block max-h-36 min-h-11 min-w-0 flex-1 resize-none overflow-y-auto overscroll-contain placeholder:text-muted-foreground md:min-h-control md:py-1.5 md:text-sm',
          )}
        />
        <Tooltip label="Enviar" align="end">
          <Button
            type="submit"
            aria-label="Enviar"
            disabled={!canSend}
            // The field keeps the focus, and with it the phone's keyboard stays open.
            onPointerDown={(event) => event.preventDefault()}
            className="min-w-11 px-0 md:min-w-control"
          >
            <Send aria-hidden />
          </Button>
        </Tooltip>
      </div>
      {tooLong && (
        <p id={noteId} role="alert" className="text-sm font-medium text-danger">
          O texto passou do limite de {number.format(limit)} caracteres. Tire{' '}
          {number.format(body.length - limit)} para enviar.
        </p>
      )}
    </form>
  );
}
