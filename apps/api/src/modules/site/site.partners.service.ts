import {
  sitePartnerProblem,
  type Actor,
  type SitePartnerCreate,
  type SitePartnerMove,
  type SitePartnerUpdate,
} from '@escolinha/shared';
import { notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import {
  closePartnerGap,
  deletePartner,
  findPartner,
  insertPartner,
  listPartners,
  listPartnersOfKind,
  lockPartners,
  nextPartnerPosition,
  setPartnerPosition,
  updatePartner,
  type SitePartnerRow,
} from './site.repository.js';
import type { SitePartnerDto, SitePartnersListDto } from './site.schemas.js';
import {
  assertPublicImages,
  auditFields,
  iso,
  mediaUrl,
  patchText,
  requireSiteManage,
  siteProblemError,
  textOrNull,
  type RequestMeta,
  type SiteDeps,
} from './site.support.js';

const partnerNotFound = () => notFound('not_found', 'Parceiro não encontrado.');

export function toPartnerDto(row: SitePartnerRow): SitePartnerDto {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    logoFileId: row.logoFileId,
    logoUrl: mediaUrl(row.logoFileId),
    linkUrl: row.linkUrl,
    position: row.position,
    active: row.active,
    isSample: row.isSample,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

/** What the audit entry records of a partner: every column but the timestamps. */
function auditSnapshot(row: SitePartnerRow): Record<string, unknown> {
  return auditFields(row, 'id', 'createdAt', 'updatedAt');
}

/** `GET /site/partners`: every partner, active or not, by kind order then position. */
export async function listSitePartners(deps: SiteDeps, actor: Actor): Promise<SitePartnersListDto> {
  requireSiteManage(actor);
  return { items: (await listPartners(deps.db)).map(toPartnerDto) };
}

/** `POST /site/partners` (M9-D3): added at the end of its kind. Never a sample. */
export async function createSitePartner(
  deps: SiteDeps,
  actor: Actor,
  input: SitePartnerCreate,
  meta: RequestMeta,
): Promise<SitePartnerDto> {
  requireSiteManage(actor);
  const problem = sitePartnerProblem(input);
  if (problem !== null) throw siteProblemError(problem);

  const partner = await deps.db.transaction(async (tx) => {
    await lockPartners(tx);
    await assertPublicImages(deps.files, tx, [input.logoFileId]);
    const created = await insertPartner(tx, {
      kind: input.kind,
      name: input.name,
      logoFileId: input.logoFileId ?? null,
      linkUrl: textOrNull(input.linkUrl ?? null),
      position: await nextPartnerPosition(tx, input.kind),
      active: input.active ?? true,
      isSample: false,
    });
    await recordAudit(tx, {
      actor,
      action: 'site.partner.create',
      entity: 'site_partner',
      entityId: created.id,
      after: auditSnapshot(created),
      ip: meta.ip,
    });
    return toPartnerDto(created);
  });
  deps.siteRevalidator.notify();
  return partner;
}

/** `PATCH /site/partners/:id`, including `active`. Editing clears `is_sample` (2026-12-11). */
export async function updateSitePartner(
  deps: SiteDeps,
  actor: Actor,
  id: string,
  input: SitePartnerUpdate,
  meta: RequestMeta,
): Promise<SitePartnerDto> {
  requireSiteManage(actor);
  const problem = sitePartnerProblem(input);
  if (problem !== null) throw siteProblemError(problem);

  const partner = await deps.db.transaction(async (tx) => {
    const current = await findPartner(tx, id);
    if (!current) throw partnerNotFound();
    await assertPublicImages(deps.files, tx, [input.logoFileId]);
    // Drizzle leaves a column alone when its value is `undefined`.
    const updated = await updatePartner(tx, id, {
      name: input.name,
      logoFileId: input.logoFileId,
      linkUrl: patchText(input.linkUrl),
      active: input.active,
      isSample: false,
    });
    await recordAudit(tx, {
      actor,
      action: 'site.partner.update',
      entity: 'site_partner',
      entityId: id,
      before: auditSnapshot(current),
      after: auditSnapshot(updated),
      ip: meta.ip,
    });
    return toPartnerDto(updated);
  });
  deps.siteRevalidator.notify();
  return partner;
}

/** `DELETE /site/partners/:id`: the later partners of its kind move up, so positions stay contiguous. */
export async function deleteSitePartner(
  deps: SiteDeps,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  requireSiteManage(actor);
  await deps.db.transaction(async (tx) => {
    await lockPartners(tx);
    const current = await findPartner(tx, id);
    if (!current) throw partnerNotFound();
    await deletePartner(tx, id);
    await closePartnerGap(tx, current.kind, current.position);
    await recordAudit(tx, {
      actor,
      action: 'site.partner.delete',
      entity: 'site_partner',
      entityId: id,
      before: auditSnapshot(current),
      ip: meta.ip,
    });
  });
  deps.siteRevalidator.notify();
}

/**
 * `POST /site/partners/:id/move`: swaps the partner with its neighbour inside the same kind (an
 * inactive neighbour counts, so the panel's order is the stored order). At the edge nothing
 * changes and nothing is audited. Answers the whole kind.
 */
export async function moveSitePartner(
  deps: SiteDeps,
  actor: Actor,
  id: string,
  input: SitePartnerMove,
  meta: RequestMeta,
): Promise<SitePartnersListDto> {
  requireSiteManage(actor);
  let moved = false;
  const list = await deps.db.transaction(async (tx) => {
    await lockPartners(tx);
    const current = await findPartner(tx, id);
    if (!current) throw partnerNotFound();
    const siblings = await listPartnersOfKind(tx, current.kind);
    const index = siblings.findIndex((partner) => partner.id === id);
    const neighbour = siblings[input.direction === 'up' ? index - 1 : index + 1];
    if (neighbour === undefined) return { items: siblings.map(toPartnerDto) };

    // The unique (kind, position) index is deferred: the swap is checked at commit.
    await setPartnerPosition(tx, current.id, neighbour.position);
    await setPartnerPosition(tx, neighbour.id, current.position);
    await recordAudit(tx, {
      actor,
      action: 'site.partner.move',
      entity: 'site_partner',
      entityId: id,
      before: { position: current.position },
      after: { position: neighbour.position },
      ip: meta.ip,
    });
    moved = true;
    return { items: (await listPartnersOfKind(tx, current.kind)).map(toPartnerDto) };
  });
  if (moved) deps.siteRevalidator.notify();
  return list;
}
