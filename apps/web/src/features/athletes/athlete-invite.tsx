import { postApiAthletesByIdInviteMutation } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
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
  const [notice, setNotice] = useState<string | null>(null);
  const invite = useMutation({
    ...postApiAthletesByIdInviteMutation(),
    onSuccess: () => void invalidate(),
  });

  function send() {
    setNotice(null);
    invite.reset();
    invite.mutate(
      { path: { id: athleteId } },
      {
        onSuccess: (result) => {
          setNotice(`Convite ${result.resent ? 'reenviado' : 'enviado'} para ${result.email}.`);
        },
      },
    );
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Button type="button" variant="secondary" disabled={invite.isPending} onClick={send}>
        {invite.isPending ? 'Enviando…' : 'Enviar convite'}
      </Button>
      <p className="text-sm text-muted-foreground">
        O convite vai para o e-mail de contato do atleta, para ele criar o próprio acesso.
      </p>
      {invite.isError && (
        <p role="alert" className="text-sm font-medium text-danger">
          {messageForError(invite.error, ATHLETE_ERROR_CODES, INVITE_ERROR)}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm font-medium">
          {notice}
        </p>
      )}
    </div>
  );
}
