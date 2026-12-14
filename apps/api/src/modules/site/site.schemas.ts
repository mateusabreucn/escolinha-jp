import { z } from 'zod';
import { SITE_IMAGE_PURPOSES } from '../files/files.images.js';

export const siteImagePurposeSchema = z.enum(SITE_IMAGE_PURPOSES);

/** Documents the multipart body of `POST /site/images`; the handler reads the parts itself. */
export const uploadSiteImageBodySchema = z.object({
  file: z
    .file()
    .describe(
      'JPEG, PNG or WEBP, at most 5 MB; the type is detected from the content, not the name',
    ),
  purpose: siteImagePurposeSchema.describe(
    'Where the image is used: a logo is cut to 800 px, the others to 2000 px',
  ),
});

export const siteImageResponseSchema = z
  .object({
    fileId: z.uuid(),
    /** The public, cacheable address of the re-encoded image: `/api/public/media/:id`. */
    url: z.string(),
  })
  .meta({ id: 'SiteImage' });

export type SiteImageResponse = z.infer<typeof siteImageResponseSchema>;
