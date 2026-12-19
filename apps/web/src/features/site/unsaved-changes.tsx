import { useEffect } from 'react';
import { useBlocker, type Blocker } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';

/**
 * Warns before closing the tab or navigating away (including switching `/site?aba=` tabs) while a
 * form has unsaved edits.
 */
export function useUnsavedChangesGuard(isDirty: boolean) {
  useEffect(() => {
    if (!isDirty) return;
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  return useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search),
  );
}

/** Confirmation dialog paired with `useUnsavedChangesGuard`. */
export function UnsavedChangesDialog({ blocker }: { blocker: Blocker }) {
  if (blocker.state !== 'blocked') return null;

  return (
    <Dialog title="Sair sem salvar?" role="alertdialog" onClose={() => blocker.reset()}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-foreground">
          Você tem alterações não salvas. Se sair agora, elas serão perdidas.
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={() => blocker.reset()}>
            Continuar editando
          </Button>
          <Button type="button" onClick={() => blocker.proceed()}>
            Sair sem salvar
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
