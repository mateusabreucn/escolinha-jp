import {
  patchApiSitePartnersByIdMutation,
  postApiSitePartnersMutation,
  type SitePartner,
} from '@escolinha/api-client';
import { SITE_LIMITS, SITE_PARTNER_KINDS, type SitePartnerKind } from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { DialogActions, FormError } from '@/features/groups/ui-parts';
import { PARTNER_KIND_LABELS, siteErrorMessage } from './labels';
import { SiteImageField, useSiteImageUpload, type SiteImage } from './site-image-field';
import { FieldError } from './site-parts';
import { useInvalidateSite } from './use-invalidate-site';

const clean = (value: string) => {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

/** Create (`partner` absent) or edit a partner (M9-D3). The kind only changes on creation. */
export function PartnerFormDialog({
  partner,
  kind: initialKind,
  onSaved,
  onClose,
}: {
  partner?: SitePartner;
  kind: SitePartnerKind;
  onSaved: () => void;
  onClose: () => void;
}) {
  const invalidate = useInvalidateSite();
  const create = useMutation(postApiSitePartnersMutation());
  const update = useMutation(patchApiSitePartnersByIdMutation());
  const saving = partner ? update : create;

  const [kind, setKind] = useState<SitePartnerKind>(partner?.kind ?? initialKind);
  const [name, setName] = useState(partner?.name ?? '');
  const [linkUrl, setLinkUrl] = useState(partner?.linkUrl ?? '');
  const [logo, setLogo] = useState<SiteImage | null>(
    partner?.logoFileId && partner.logoUrl
      ? { fileId: partner.logoFileId, url: partner.logoUrl }
      : null,
  );
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const upload = useSiteImageUpload('logo', setLogo);

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === '') {
      setNameProblem('Informe o nome do parceiro.');
      return;
    }
    setNameProblem(null);
    saving.reset();
    const done = {
      onSuccess: () => {
        void invalidate();
        onSaved();
        onClose();
      },
    };
    if (!partner) {
      create.mutate(
        {
          body: {
            kind,
            name: trimmed,
            ...(logo && { logoFileId: logo.fileId }),
            ...(clean(linkUrl) && { linkUrl: clean(linkUrl) }),
          },
        },
        done,
      );
      return;
    }
    const body: Record<string, string | null> = {};
    if (trimmed !== partner.name) body.name = trimmed;
    if (clean(linkUrl) !== partner.linkUrl) body.linkUrl = clean(linkUrl);
    if (logo?.fileId !== partner.logoFileId) body.logoFileId = logo?.fileId ?? null;
    if (Object.keys(body).length === 0) {
      onClose();
      return;
    }
    update.mutate({ path: { id: partner.id }, body }, done);
  }

  const failure = saving.error
    ? siteErrorMessage(saving.error, 'Não foi possível salvar o parceiro. Tente novamente.')
    : null;
  const linkError = failure?.field === 'link' ? failure.message : null;
  const imageError = upload.error ?? (failure?.field === 'image' ? failure.message : null);
  const altName = name.trim();

  return (
    <Dialog title={partner ? 'Editar parceiro' : 'Novo parceiro'} onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {failure?.field === 'form' && <FormError>{failure.message}</FormError>}

        <div className="flex flex-col gap-1">
          <Label htmlFor="partner-kind">Grupo</Label>
          <Select
            id="partner-kind"
            value={kind}
            disabled={partner !== undefined}
            onChange={(event) => setKind(event.target.value as SitePartnerKind)}
          >
            {SITE_PARTNER_KINDS.map((option) => (
              <option key={option} value={option}>
                {PARTNER_KIND_LABELS[option]}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="partner-name">Nome</Label>
          <Input
            id="partner-name"
            autoComplete="off"
            maxLength={SITE_LIMITS.partnerName}
            value={name}
            onChange={(event) => setName(event.target.value)}
            {...(nameProblem && {
              'aria-invalid': true,
              'aria-describedby': 'partner-name-error',
            })}
          />
          {nameProblem && <FieldError id="partner-name-error">{nameProblem}</FieldError>}
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="partner-link">Link (opcional)</Label>
          <Input
            id="partner-link"
            type="url"
            inputMode="url"
            autoComplete="off"
            placeholder="https://"
            value={linkUrl}
            onChange={(event) => setLinkUrl(event.target.value)}
            {...(linkError && { 'aria-invalid': true, 'aria-describedby': 'partner-link-error' })}
          />
          {linkError && <FieldError id="partner-link-error">{linkError}</FieldError>}
        </div>

        <SiteImageField
          name="Logo"
          pickLabel="Escolher logo"
          changeLabel="Trocar logo"
          previewAlt={altName || 'Pré-visualização da logo'}
          hint="JPEG, PNG ou WebP, até 5 MB. A logo precisa ser enviada para o parceiro aparecer no site."
          image={logo}
          pending={upload.pending}
          error={imageError}
          onChoose={upload.upload}
        />
        {altName && (
          <p className="text-sm text-muted-foreground">Texto alternativo da logo: {altName}</p>
        )}

        <DialogActions
          submitLabel="Salvar"
          pendingLabel="Salvando…"
          pending={saving.isPending}
          disabled={upload.pending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
