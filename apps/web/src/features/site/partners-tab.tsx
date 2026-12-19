import {
  deleteApiSitePartnersByIdMutation,
  getApiSitePartnersOptions,
  patchApiSitePartnersByIdMutation,
  postApiSitePartnersByIdMoveMutation,
  type SitePartner,
} from '@escolinha/api-client';
import { SITE_PARTNER_KINDS, type SitePartnerKind } from '@escolinha/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge, FormError, LoadingNote, RetryNote, StatusNote } from '@/features/groups/ui-parts';
import {
  PARTNERS_LOAD_ERROR,
  PARTNER_KIND_LABELS,
  SAVED_MESSAGE,
  siteErrorMessage,
} from './labels';
import { PartnerFormDialog } from './partner-form-dialog';
import { ConfirmDeleteDialog, SampleBadge } from './site-parts';
import { useInvalidateSite } from './use-invalidate-site';

type Dialog =
  | { kind: 'form'; partnerKind: SitePartnerKind; partner?: SitePartner }
  | { kind: 'delete'; partner: SitePartner };

/** "Parceiros" tab (M9-D3): the six kinds as groups, each in the order the site shows them. */
export function PartnersTab() {
  const invalidate = useInvalidateSite();
  const partners = useQuery({ ...getApiSitePartnersOptions(), retry: false });
  const update = useMutation(patchApiSitePartnersByIdMutation());
  const move = useMutation(postApiSitePartnersByIdMoveMutation());
  const remove = useMutation(deleteApiSitePartnersByIdMutation());
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [saved, setSaved] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);

  if (partners.isPending) return <LoadingNote />;
  if (partners.isError) {
    return <RetryNote message={PARTNERS_LOAD_ERROR} onRetry={() => void partners.refetch()} />;
  }
  const items = partners.data.items;
  const closeDialog = () => {
    setDialog(null);
    remove.reset();
  };

  function run(
    action: () => void,
    start: () => void = () => {
      setSaved(false);
      setRowError(null);
    },
  ) {
    start();
    action();
  }

  const failed = (error: unknown) =>
    setRowError(
      siteErrorMessage(error, 'Não foi possível salvar a alteração. Tente novamente.').message,
    );
  const done = {
    onSuccess: () => {
      void invalidate();
      setSaved(true);
    },
    onError: failed,
  };

  return (
    <div className="flex flex-col gap-6 py-4">
      {items.length === 0 && <p>Nenhum parceiro cadastrado.</p>}
      {saved && <StatusNote>{SAVED_MESSAGE}</StatusNote>}
      {rowError && <FormError>{rowError}</FormError>}

      {SITE_PARTNER_KINDS.map((kind) => {
        const group = items
          .filter((partner) => partner.kind === kind)
          .sort((a, b) => a.position - b.position);
        const label = PARTNER_KIND_LABELS[kind];
        return (
          <section key={kind} aria-label={label} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">{label}</h2>
              <Button
                type="button"
                variant="secondary"
                aria-label={`Adicionar em ${label}`}
                onClick={() => {
                  setSaved(false);
                  setDialog({ kind: 'form', partnerKind: kind });
                }}
              >
                <Plus aria-hidden className="size-4" />
                Adicionar
              </Button>
            </div>
            {group.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum parceiro neste grupo.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {group.map((partner, index) => (
                  <li
                    key={partner.id}
                    aria-label={partner.name}
                    className="flex min-w-0 flex-col gap-3 rounded-lg border border-border p-3 sm:flex-row sm:items-center"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      {partner.logoUrl ? (
                        <img
                          src={partner.logoUrl}
                          alt={partner.name}
                          className="h-14 w-20 shrink-0 rounded-md border border-border bg-muted object-contain"
                        />
                      ) : (
                        <span className="flex h-14 w-20 shrink-0 items-center justify-center rounded-md border border-border bg-muted px-1 text-center text-xs text-muted-foreground">
                          Sem logo
                        </span>
                      )}
                      <div className="flex min-w-0 flex-col gap-1">
                        <p className="font-medium [overflow-wrap:anywhere]">{partner.name}</p>
                        {partner.linkUrl && (
                          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                            {partner.linkUrl}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          {!partner.active && <Badge tone="neutral">Inativo</Badge>}
                          {partner.isSample && <SampleBadge />}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        aria-label={`Mover ${partner.name} para cima`}
                        disabled={index === 0 || move.isPending}
                        onClick={() =>
                          run(() =>
                            move.mutate(
                              { path: { id: partner.id }, body: { direction: 'up' } },
                              done,
                            ),
                          )
                        }
                      >
                        <ArrowUp aria-hidden className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        aria-label={`Mover ${partner.name} para baixo`}
                        disabled={index === group.length - 1 || move.isPending}
                        onClick={() =>
                          run(() =>
                            move.mutate(
                              { path: { id: partner.id }, body: { direction: 'down' } },
                              done,
                            ),
                          )
                        }
                      >
                        <ArrowDown aria-hidden className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        aria-label={`Editar ${partner.name}`}
                        onClick={() => {
                          setSaved(false);
                          setDialog({ kind: 'form', partnerKind: kind, partner });
                        }}
                      >
                        <Pencil aria-hidden className="size-4" />
                        Editar
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        aria-label={`${partner.active ? 'Desativar' : 'Ativar'} ${partner.name}`}
                        disabled={update.isPending}
                        onClick={() =>
                          run(() =>
                            update.mutate(
                              { path: { id: partner.id }, body: { active: !partner.active } },
                              done,
                            ),
                          )
                        }
                      >
                        {partner.active ? (
                          <EyeOff aria-hidden className="size-4" />
                        ) : (
                          <Eye aria-hidden className="size-4" />
                        )}
                        {partner.active ? 'Desativar' : 'Ativar'}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        aria-label={`Excluir ${partner.name}`}
                        onClick={() => setDialog({ kind: 'delete', partner })}
                      >
                        <Trash2 aria-hidden className="size-4" />
                        Excluir
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}

      {dialog?.kind === 'form' && (
        <PartnerFormDialog
          {...(dialog.partner && { partner: dialog.partner })}
          kind={dialog.partnerKind}
          onSaved={() => setSaved(true)}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDeleteDialog
          title="Excluir parceiro"
          message={`Excluir "${dialog.partner.name}" do site? A logo também é apagada. Isso não pode ser desfeito.`}
          pending={remove.isPending}
          error={
            remove.error
              ? siteErrorMessage(
                  remove.error,
                  'Não foi possível excluir o parceiro. Tente novamente.',
                ).message
              : null
          }
          onConfirm={() =>
            remove.mutate(
              { path: { id: dialog.partner.id } },
              {
                onSuccess: () => {
                  void invalidate();
                  setSaved(true);
                  closeDialog();
                },
              },
            )
          }
          onClose={closeDialog}
        />
      )}
    </div>
  );
}
