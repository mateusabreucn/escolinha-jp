import { postApiSiteRacesCopyYearMutation } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormError } from '@/features/groups/ui-parts';
import { siteErrorMessage } from './labels';
import { useInvalidateSite } from './use-invalidate-site';

/** Shows the new year before it copies the previous year's races into it (M9 spec §4.3). */
export function CopyRacesDialog({
  fromYear,
  toYear,
  onSaved,
  onClose,
}: {
  fromYear: number;
  toYear: number;
  onSaved: () => void;
  onClose: () => void;
}) {
  const invalidate = useInvalidateSite();
  const copy = useMutation(postApiSiteRacesCopyYearMutation());
  const failure = copy.error
    ? siteErrorMessage(copy.error, 'Não foi possível copiar as corridas. Tente novamente.')
    : null;

  return (
    <Dialog title="Copiar corridas do ano anterior" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">
          As corridas são copiadas com as datas um ano à frente, e cada uma ganha um banner próprio.
        </p>
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt className="text-muted-foreground">Copiar do ano</dt>
          <dd className="font-semibold">{fromYear}</dd>
          <dt className="text-muted-foreground">Criar no ano</dt>
          <dd className="font-semibold">{toYear}</dd>
        </dl>
        {failure && <FormError>{failure.message}</FormError>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={copy.isPending}
            onClick={() => {
              copy.reset();
              copy.mutate(
                { body: { fromYear, toYear } },
                {
                  onSuccess: () => {
                    void invalidate();
                    onSaved();
                    onClose();
                  },
                },
              );
            }}
          >
            {copy.isPending ? 'Copiando…' : 'Copiar corridas'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
