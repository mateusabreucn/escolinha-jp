import { postApiAthletesByIdInviteMutation } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { messageForError } from '@/features/auth/api-error';
import { useInvalidateAthletes } from './hooks';
import { ATHLETE_ERROR_CODES } from './labels';

const INVITE_ERROR = 'Não foi possível enviar o convite. Tente novamente.';

/**
 * "Enviar convite" for an adult athlete's own login (M4-D24), management and admin only. The
 * profile does not say whether a login exists, so the API answers `has_login` when it does; the
 * invite goes to the stored contact email, never to one typed here.
 */
export function AthleteInvite({ athleteId }: { athleteId: string }) {
  const invalidate = useInvalidateAthletes();
  const invite = useMutation({
    ...postApiAthletesByIdInviteMutation(),
    onSuccess: () => void invalidate(),
    onError: (error) => toast.error(messageForError(error, ATHLETE_ERROR_CODES, INVITE_ERROR)),
  });

  function send() {
    invite.mutate(
      { path: { id: athleteId } },
      {
        onSuccess: (result) => {
          toast.success(`Convite ${result.resent ? 'reenviado' : 'enviado'} para ${result.email}.`);
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-1 md:max-w-72 md:items-end md:text-right">
      <Button type="button" variant="secondary" disabled={invite.isPending} onClick={send}>
        {invite.isPending ? 'Enviando…' : 'Enviar convite'}
      </Button>
      <p className="text-sm text-muted-foreground">
        O convite vai para o e-mail de contato do atleta, para ele criar o próprio acesso.
      </p>
    </div>
  );
}
