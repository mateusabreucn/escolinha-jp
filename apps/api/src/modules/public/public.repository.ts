import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  events,
  foundationSettings,
  postImages,
  posts,
  sitePartners,
  siteRaces,
  siteSettings,
} from '../../db/schema/index.js';
import type { DbExecutor } from '../auth/auth.repository.js';

// The only file of the public module that touches tables. Every query names the columns it reads,
// so a wider row never reaches the service, and every post query goes through `isPublicPost`.

const POST_ID = sql`"posts"."id"`;

/**
 * A post the site may show: `is_public`, not deleted, not a poll, and aimed at everyone only. The
 * last two are what M8 already enforces on every write (`postProblem`, the `posts_public_not_poll`
 * check); repeating them here keeps a row forced public by hand off the site. It is not an
 * audience rule: no reader is involved, and everyone-only is `isEveryoneOnly` (M8-D7) in SQL.
 */
function isPublicPost(): SQL {
  return and(
    eq(posts.isPublic, true),
    isNull(posts.deletedAt),
    ne(posts.type, 'poll'),
    sql`exists (select 1 from post_targets t where t.post_id = ${POST_ID} and t.kind = 'everyone')`,
    sql`not exists (select 1 from post_targets t where t.post_id = ${POST_ID} and t.kind <> 'everyone')`,
  )!;
}

export interface PublicPostCursor {
  /** `created_at` to the microsecond, as Postgres keeps it. */
  createdAt: string;
  id: string;
}

const postColumns = {
  id: posts.id,
  type: posts.type,
  title: posts.title,
  body: posts.body,
  createdAt: posts.createdAt,
  createdAtCursor: sql<string>`to_char(${posts.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
};

export interface PublicPostRow {
  id: string;
  type: 'notice' | 'news' | 'achievement' | 'poll';
  title: string;
  body: string | null;
  createdAt: Date;
  createdAtCursor: string;
}

/** Newest first; the id breaks ties so a page boundary never skips or repeats a post. */
export function listPublicPosts(
  db: DbExecutor,
  options: { limit: number; cursor?: PublicPostCursor | undefined },
): Promise<PublicPostRow[]> {
  const conditions = [isPublicPost()];
  if (options.cursor) {
    const { createdAt, id } = options.cursor;
    conditions.push(
      or(
        sql`${posts.createdAt} < ${createdAt}::timestamptz`,
        and(sql`${posts.createdAt} = ${createdAt}::timestamptz`, sql`${posts.id} > ${id}::uuid`),
      )!,
    );
  }
  return db
    .select(postColumns)
    .from(posts)
    .where(and(...conditions))
    .orderBy(desc(posts.createdAt), asc(posts.id))
    .limit(options.limit);
}

export async function findPublicPost(db: DbExecutor, id: string): Promise<PublicPostRow | null> {
  const [row] = await db
    .select(postColumns)
    .from(posts)
    .where(and(eq(posts.id, id), isPublicPost()))
    .limit(1);
  return row ?? null;
}

/** The public copies of the posts' images, in order. An image with no copy is not public. */
export function listPublicPostImages(
  db: DbExecutor,
  postIds: string[],
): Promise<{ postId: string; publicFileId: string; caption: string | null }[]> {
  if (postIds.length === 0) return Promise.resolve([]);
  return db
    .select({
      postId: postImages.postId,
      publicFileId: sql<string>`${postImages.publicFileId}`,
      caption: postImages.caption,
    })
    .from(postImages)
    .where(and(inArray(postImages.postId, postIds), isNotNull(postImages.publicFileId)))
    .orderBy(asc(postImages.postId), asc(postImages.position));
}

export function listSitemapPosts(db: DbExecutor): Promise<{ id: string; updatedAt: Date }[]> {
  return db
    .select({ id: posts.id, updatedAt: posts.updatedAt })
    .from(posts)
    .where(isPublicPost())
    .orderBy(desc(posts.createdAt), asc(posts.id));
}

// ---- the home -------------------------------------------------------------------------------

export async function findSiteSettings(db: DbExecutor) {
  const [row] = await db
    .select({
      activeCircuitYear: siteSettings.activeCircuitYear,
      heroHeadline: siteSettings.heroHeadline,
      heroSubline: siteSettings.heroSubline,
      heroImageFileId: siteSettings.heroImageFileId,
      aboutText: siteSettings.aboutText,
      aboutImageFileId: siteSettings.aboutImageFileId,
      aboutNumbers: siteSettings.aboutNumbers,
      instagramUrl: siteSettings.instagramUrl,
      whatsapp: siteSettings.whatsapp,
      openingHours: siteSettings.openingHours,
      directionsNote: siteSettings.directionsNote,
      mapUrl: siteSettings.mapUrl,
      showRaces: siteSettings.showRaces,
      showAbout: siteSettings.showAbout,
      showPartners: siteSettings.showPartners,
      showNews: siteSettings.showNews,
      showEvents: siteSettings.showEvents,
    })
    .from(siteSettings)
    .where(eq(siteSettings.id, 1))
    .limit(1);
  return row ?? null;
}

/** Name, address, phone, e-mail and CBAt data only (M9-D11): never the CNPJ or other settings. */
export async function findPublicFoundation(db: DbExecutor) {
  const [row] = await db
    .select({
      name: foundationSettings.name,
      address: foundationSettings.address,
      phone: foundationSettings.phone,
      email: foundationSettings.email,
      cbatClubCode: foundationSettings.cbatClubCode,
      cbatClubAcronym: foundationSettings.cbatClubAcronym,
    })
    .from(foundationSettings)
    .where(eq(foundationSettings.id, 1))
    .limit(1);
  return row ?? null;
}

/** The races of a year that have a banner (M9-D2: the banner is required to show), oldest first. */
export function listPublicRaces(db: DbExecutor, year: number) {
  return db
    .select({
      id: siteRaces.id,
      title: siteRaces.title,
      raceDate: siteRaces.raceDate,
      city: siteRaces.city,
      place: siteRaces.place,
      imageFileId: sql<string>`${siteRaces.imageFileId}`,
      registrationUrl: siteRaces.registrationUrl,
      note: siteRaces.note,
    })
    .from(siteRaces)
    .where(and(eq(siteRaces.circuitYear, year), isNotNull(siteRaces.imageFileId)))
    .orderBy(asc(siteRaces.raceDate), asc(siteRaces.title), asc(siteRaces.id));
}

/** Active partners with a logo, in the kind order of the site (the enum order), then position. */
export function listPublicPartners(db: DbExecutor) {
  return db
    .select({
      id: sitePartners.id,
      kind: sitePartners.kind,
      name: sitePartners.name,
      logoFileId: sql<string>`${sitePartners.logoFileId}`,
      linkUrl: sitePartners.linkUrl,
    })
    .from(sitePartners)
    .where(and(eq(sitePartners.active, true), isNotNull(sitePartners.logoFileId)))
    .orderBy(asc(sitePartners.kind), asc(sitePartners.position), asc(sitePartners.id));
}

/**
 * Open, not cancelled events marked for the site that end after `from` (the start of today in Rio
 * Verde: an event that ends after it has its last day today or later), by start.
 */
export function listWebsiteEvents(db: DbExecutor, from: Date, limit: number) {
  return db
    .select({
      id: events.id,
      title: events.title,
      startsAt: events.startsAt,
      endsAt: events.endsAt,
      locationText: events.locationText,
      city: events.city,
      state: events.state,
    })
    .from(events)
    .where(
      and(
        eq(events.showOnWebsite, true),
        eq(events.access, 'open'),
        isNull(events.cancelledAt),
        gt(events.endsAt, from),
      ),
    )
    .orderBy(asc(events.startsAt), asc(events.id))
    .limit(limit);
}
