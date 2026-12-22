import { postApiAuthLogoutMutation } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { toast } from '@/components/ui/sonner';
import { signOutWarning } from '@/features/attendance/labels';
import { forgetSignedOutUser } from '@/features/attendance/offline-db';
import { useQueuedMarks } from '@/features/attendance/use-offline-queue';
import { readApiError } from '@/features/auth/api-error';

/**
 * "Sair", from the app header and from the expired password screen. With roll call marks still on
 * the phone it asks first: render `confirmation` wherever `signOut` is offered.
 */
export function useSignOut(userId: string | null) {
  const navigate = useNavigate();
  const unsent = useQueuedMarks(userId)?.length ?? 0;
  const [confirming, setConfirming] = useState(false);
  const logout = useMutation({
    ...postApiAuthLogoutMutation(),
    onSuccess: leave,
    // A 401 means the session is already gone, which is what logging out wanted.
    onError: (error) => {
      if (readApiError(error)?.code === 'unauthorized') void leave();
      else toast.error('Não foi possível sair agora. Tente novamente.');
    },
  });

  // The public layout drops the cached data once the protected screens are gone. On a shared
  // phone, the user cached for the offline roll call goes too; unsent marks stay (M6-D6).
  async function leave() {
    if (userId !== null) await forgetSignedOutUser(userId).catch(() => undefined);
    return navigate('/entrar', { replace: true });
  }

  function signOut() {
    if (unsent > 0) setConfirming(true);
    else logout.mutate({});
  }

  const confirmation = confirming && (
    <Dialog
      title="Sair com marcações pendentes?"
      role="alertdialog"
      onClose={() => setConfirming(false)}
    >
      <p className="mb-4">{signOutWarning(unsent)}</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={() => setConfirming(false)}>
          Cancelar
        </Button>
        <Button
          type="button"
          onClick={() => {
            setConfirming(false);
            logout.mutate({});
          }}
        >
          Sair mesmo assim
        </Button>
      </div>
    </Dialog>
  );

  return { signOut, signingOut: logout.isPending, confirmation };
}
