import {
  SITE_PARTNER_KINDS,
  SITE_RACE_STATUSES,
  type MarkdownBlock,
  type MarkdownDocument,
  type MarkdownInline,
} from '@escolinha/shared';
import { z } from 'zod';

// Response schemas of the public read API (M9-D11). Each one is an allowlist: a field that is not
// named here is stripped before the answer leaves the server, so a wider row can never leak. None
// of them has a user id, a person, an e-mail other than the foundation's, a target, a counter, or
// a sample marker (M9-D22).

// ---- the limited Markdown tree (M8-D5), the only form a public text is sent in ------------------

const markdownInlineSchema: z.ZodType<MarkdownInline> = z
  .lazy(() =>
    z.union([
      z.object({ type: z.literal('text'), text: z.string() }),
      z.object({ type: z.literal('lineBreak') }),
      z.object({ type: z.literal('bold'), children: z.array(markdownInlineSchema) }),
      z.object({ type: z.literal('italic'), children: z.array(markdownInlineSchema) }),
      z.object({
        type: z.literal('link'),
        href: z.string().describe('http or https only'),
        children: z.array(markdownInlineSchema),
      }),
    ]),
  )
  .meta({ id: 'MarkdownInline' });

const markdownBlockSchema: z.ZodType<MarkdownBlock> = z.union([
  z.object({ type: z.literal('paragraph'), children: z.array(markdownInlineSchema) }),
  z.object({ type: z.literal('bulletList'), items: z.array(z.array(markdownInlineSchema)) }),
  z.object({
    type: z.literal('orderedList'),
    start: z.number().int(),
    items: z.array(z.array(markdownInlineSchema)),
  }),
]);

export const markdownDocumentSchema: z.ZodType<MarkdownDocument> = z
  .object({ type: z.literal('document'), children: z.array(markdownBlockSchema) })
  .meta({
    id: 'MarkdownDocument',
    description:
      'Limited Markdown (M8-D5) as a tree; render each node as an element, never as HTML',
  });

// ---- posts (M9-D6) --------------------------------------------------------------------------

/** The post types that can be public: a poll never is (M8-D7). */
export const PUBLIC_POST_TYPES = ['notice', 'news', 'achievement'] as const;

const mediaUrl = z
  .string()
  .describe('The public, cacheable image address: `/api/public/media/:id`');
const day = z.iso.date().describe('YYYY-MM-DD, Rio Verde');

export const publicPostSchema = z
  .object({
    id: z.uuid(),
    type: z.enum(PUBLIC_POST_TYPES),
    title: z.string(),
    day: day.describe('The day the post was published (YYYY-MM-DD, Rio Verde)'),
    body: markdownDocumentSchema,
    images: z.array(
      z.object({ url: mediaUrl, caption: z.string().nullable() }).meta({ id: 'PublicPostImage' }),
    ),
  })
  .meta({ id: 'PublicPost' });
export type PublicPostDto = z.infer<typeof publicPostSchema>;

export const publicPostsQuerySchema = z.object({
  cursor: z.string().max(200).optional().describe('`nextCursor` of the previous page'),
});

export const publicPostsPageSchema = z
  .object({ items: z.array(publicPostSchema), nextCursor: z.string().nullable() })
  .meta({ id: 'PublicPostsPage' });

// Any text: an id that is not a uuid answers 404 like an unknown one.
export const publicPostParamsSchema = z.object({ id: z.string().max(64) });

export const publicSitemapSchema = z
  .object({
    posts: z.array(z.object({ id: z.uuid(), updatedAt: z.iso.datetime({ offset: true }) })),
  })
  .meta({ id: 'PublicSitemap' });

// ---- the home (M9-D1..D5, D7) ---------------------------------------------------------------

const nullableText = z.string().nullable();

export const publicSiteSchema = z
  .object({
    settings: z.object({
      activeCircuitYear: z.number().int(),
      heroHeadline: nullableText,
      heroSubline: nullableText,
      heroImageUrl: mediaUrl.nullable(),
      aboutText: markdownDocumentSchema.nullable(),
      aboutImageUrl: mediaUrl.nullable(),
      aboutNumbers: z.array(z.object({ label: z.string(), value: z.string() })),
      instagramUrl: nullableText,
      whatsapp: nullableText.describe('Digits only'),
      openingHours: nullableText,
      directionsNote: nullableText,
      mapUrl: nullableText,
    }),
    foundation: z.object({
      name: nullableText,
      address: nullableText,
      phone: nullableText,
      email: nullableText,
      cbatClubCode: nullableText,
      cbatClubAcronym: nullableText,
    }),
    sections: z
      .object({
        races: z.boolean(),
        about: z.boolean(),
        partners: z.boolean(),
        news: z.boolean(),
        events: z.boolean(),
      })
      .describe('The switches of the panel; a hidden section comes back empty'),
    races: z.array(
      z.object({
        id: z.uuid(),
        title: z.string(),
        raceDate: day,
        city: z.string(),
        place: nullableText,
        imageUrl: mediaUrl,
        registrationUrl: nullableText,
        note: nullableText,
        status: z.enum(SITE_RACE_STATUSES),
      }),
    ),
    partners: z.array(
      z.object({
        id: z.uuid(),
        kind: z.enum(SITE_PARTNER_KINDS),
        name: z.string(),
        logoUrl: mediaUrl,
        linkUrl: nullableText,
      }),
    ),
    news: z.array(publicPostSchema).describe('The 3 newest public posts'),
    events: z
      .array(
        z.object({
          id: z.uuid(),
          title: z.string(),
          firstDay: day,
          lastDay: day,
          place: nullableText,
        }),
      )
      .describe('The next 4 open events shown on the site'),
  })
  .meta({ id: 'PublicSite' });
export type PublicSiteDto = z.infer<typeof publicSiteSchema>;
