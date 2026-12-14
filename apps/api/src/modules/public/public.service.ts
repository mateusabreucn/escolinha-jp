import {
  eventFirstDay,
  eventLastDay,
  eventPlace,
  localDay,
  localYear,
  parseMarkdown,
  siteRaceStatus,
  startOfLocalDay,
  type MarkdownDocument,
} from '@escolinha/shared';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { HttpError, notFound } from '../../http/errors.js';
import { publicMediaUrl } from '../site/site.images.service.js';
import {
  findPublicFoundation,
  findPublicPost,
  findSiteSettings,
  listPublicPartners,
  listPublicPostImages,
  listPublicPosts,
  listPublicRaces,
  listSitemapPosts,
  listWebsiteEvents,
  type PublicPostCursor,
  type PublicPostRow,
} from './public.repository.js';
import type { PublicPostDto, PublicSiteDto } from './public.schemas.js';

// The public read side (M9-D6, D7, D11). Nothing here has an actor: every function answers the
// same thing to everyone, and anything that is not public is simply not found.

export interface PublicDeps {
  db: Db;
  now: () => Date;
}

export const PUBLIC_POSTS_PAGE_SIZE = 12;
const NEWS_COUNT = 3;
const EVENTS_COUNT = 4;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EMPTY_DOCUMENT: MarkdownDocument = { type: 'document', children: [] };

// ---- posts ----------------------------------------------------------------------------------

const cursorSchema = z.strictObject({
  createdAt: z.iso.datetime({ precision: 6 }),
  id: z.uuid(),
});

const invalidCursor = () =>
  new HttpError(400, 'validation_failed', 'Cursor de paginação inválido.');

function encodeCursor(row: PublicPostRow): string {
  const payload: PublicPostCursor = { createdAt: row.createdAtCursor, id: row.id };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeCursor(raw: string): PublicPostCursor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  const result = cursorSchema.safeParse(parsed);
  if (!result.success) throw invalidCursor();
  return result.data;
}

/** Rows to the public view: the body as a tree, the day, and only the public copies of images. */
async function toPublicPosts(db: Db, rows: PublicPostRow[]): Promise<PublicPostDto[]> {
  const images = await listPublicPostImages(
    db,
    rows.map((row) => row.id),
  );
  return rows.map((row) => ({
    id: row.id,
    // The repository never answers a poll; the schema's enum refuses one if it ever did.
    type: row.type as PublicPostDto['type'],
    title: row.title,
    day: localDay(row.createdAt),
    body: row.body === null ? EMPTY_DOCUMENT : parseMarkdown(row.body),
    images: images
      .filter((image) => image.postId === row.id)
      .map((image) => ({ url: publicMediaUrl(image.publicFileId), caption: image.caption })),
  }));
}

export async function listPublicPostsPage(
  { db }: PublicDeps,
  rawCursor: string | undefined,
): Promise<{ items: PublicPostDto[]; nextCursor: string | null }> {
  const cursor = rawCursor === undefined ? undefined : decodeCursor(rawCursor);
  const rows = await listPublicPosts(db, { limit: PUBLIC_POSTS_PAGE_SIZE + 1, cursor });
  const page = rows.slice(0, PUBLIC_POSTS_PAGE_SIZE);
  const last = page[page.length - 1];
  return {
    items: await toPublicPosts(db, page),
    nextCursor: rows.length > PUBLIC_POSTS_PAGE_SIZE && last ? encodeCursor(last) : null,
  };
}

/** One public post; 404 for anything else, never 403 (M9-D11). */
export async function getPublicPost({ db }: PublicDeps, id: string): Promise<PublicPostDto> {
  if (!UUID.test(id)) throw notFound();
  const row = await findPublicPost(db, id);
  if (!row) throw notFound();
  const [post] = await toPublicPosts(db, [row]);
  return post!;
}

export async function getPublicSitemap({
  db,
}: PublicDeps): Promise<{ posts: { id: string; updatedAt: string }[] }> {
  const rows = await listSitemapPosts(db);
  return { posts: rows.map((row) => ({ id: row.id, updatedAt: row.updatedAt.toISOString() })) };
}

// ---- the home -------------------------------------------------------------------------------

const mediaUrlOrNull = (fileId: string | null) => (fileId === null ? null : publicMediaUrl(fileId));

/**
 * Everything the home needs in one answer (M9 spec §5). A section switched off comes back empty;
 * with no settings row yet (fresh install) the site gets the defaults: every section on, no texts.
 */
export async function getPublicSite({ db, now }: PublicDeps): Promise<PublicSiteDto> {
  const today = now();
  const settings = await findSiteSettings(db);
  const sections = {
    races: settings?.showRaces ?? true,
    about: settings?.showAbout ?? true,
    partners: settings?.showPartners ?? true,
    news: settings?.showNews ?? true,
    events: settings?.showEvents ?? true,
  };
  const activeCircuitYear = settings?.activeCircuitYear ?? localYear(today);

  const [foundation, races, partners, news, upcoming] = await Promise.all([
    findPublicFoundation(db),
    sections.races ? listPublicRaces(db, activeCircuitYear) : [],
    sections.partners ? listPublicPartners(db) : [],
    sections.news ? listPublicPosts(db, { limit: NEWS_COUNT }) : [],
    sections.events ? listWebsiteEvents(db, startOfLocalDay(localDay(today)), EVENTS_COUNT) : [],
  ]);

  return {
    settings: {
      activeCircuitYear,
      heroHeadline: settings?.heroHeadline ?? null,
      heroSubline: settings?.heroSubline ?? null,
      heroImageUrl: mediaUrlOrNull(settings?.heroImageFileId ?? null),
      aboutText: sections.about && settings?.aboutText ? parseMarkdown(settings.aboutText) : null,
      aboutImageUrl: sections.about ? mediaUrlOrNull(settings?.aboutImageFileId ?? null) : null,
      aboutNumbers: sections.about ? (settings?.aboutNumbers ?? []) : [],
      instagramUrl: settings?.instagramUrl ?? null,
      whatsapp: settings?.whatsapp ?? null,
      openingHours: settings?.openingHours ?? null,
      directionsNote: settings?.directionsNote ?? null,
      mapUrl: settings?.mapUrl ?? null,
    },
    foundation: {
      name: foundation?.name ?? null,
      address: foundation?.address ?? null,
      phone: foundation?.phone ?? null,
      email: foundation?.email ?? null,
      cbatClubCode: foundation?.cbatClubCode ?? null,
      cbatClubAcronym: foundation?.cbatClubAcronym ?? null,
    },
    sections,
    races: races.map((race) => ({
      id: race.id,
      title: race.title,
      raceDate: race.raceDate,
      city: race.city,
      place: race.place,
      imageUrl: publicMediaUrl(race.imageFileId),
      registrationUrl: race.registrationUrl,
      note: race.note,
      status: siteRaceStatus(race, today),
    })),
    partners: partners.map((partner) => ({
      id: partner.id,
      kind: partner.kind,
      name: partner.name,
      logoUrl: publicMediaUrl(partner.logoFileId),
      linkUrl: partner.linkUrl,
    })),
    news: await toPublicPosts(db, news),
    events: upcoming.map((event) => {
      const place = eventPlace({
        location: event.locationText,
        city: event.city,
        state: event.state,
      });
      return {
        id: event.id,
        title: event.title,
        firstDay: eventFirstDay(event),
        lastDay: eventLastDay(event),
        place: place === '' ? null : place,
      };
    }),
  };
}
