import { can, siteProblemMessage, type Actor, type SiteProblem } from '@escolinha/shared';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError } from '../../http/errors.js';
import type { DbExecutor } from '../auth/auth.repository.js';
import type { RequestMeta } from '../catalogs/catalogs.service.js';
import type { FilesApi } from '../files/files.plugin.js';
import type { SiteRevalidator } from './revalidate.js';
import { publicMediaUrl } from './site.images.service.js';

export type { RequestMeta };

export interface SiteDeps {
  db: Db;
  files: FilesApi;
  /** The clock: the Rio Verde day decides a race's status and the default circuit year. */
  now: () => Date;
  log: { warn(data: object, message: string): void };
  siteRevalidator: SiteRevalidator;
}

/** `site.manage` (M9-D13): the first thing every management function does. */
export function requireSiteManage(actor: Actor): void {
  if (!can(actor, 'site.manage')) throw forbidden();
}

export const siteProblemError = (problem: SiteProblem) =>
  new HttpError(400, problem, siteProblemMessage(problem));

const invalidImage = () =>
  new HttpError(400, 'invalid_image', 'Escolha uma imagem enviada pelo painel do site.');

/**
 * An image id sent in any site field must be a `site_image` file in the public bucket (M9-3):
 * a private file, an unknown id and a file of another kind are all 400 `invalid_image`.
 */
export async function assertPublicImages(
  files: FilesApi,
  executor: DbExecutor,
  ids: readonly (string | null | undefined)[],
): Promise<void> {
  for (const id of ids) {
    if (id === null || id === undefined) continue;
    if (!(await files.isPublicImage(executor, id))) throw invalidImage();
  }
}

/** A stored image as the panel shows it: the public media address, or null without an image. */
export const mediaUrl = (fileId: string | null): string | null =>
  fileId === null ? null : publicMediaUrl(fileId);

/** The text the panel sent, as stored: trimmed, and an empty text clears the field. */
export const textOrNull = (value: string | null): string | null => {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};

/** Like `textOrNull`, but `undefined` stays `undefined`: a field the client did not send is left alone. */
export const patchText = (value: string | null | undefined): string | null | undefined =>
  value === undefined ? undefined : textOrNull(value);

export const iso = (value: Date): string => value.toISOString();

/** A row for the audit entry: every column but the ones listed (ids and timestamps). */
export function auditFields<T extends object>(
  row: T,
  ...skip: (keyof T)[]
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).filter(([key]) => !(skip as string[]).includes(key)),
  );
}
