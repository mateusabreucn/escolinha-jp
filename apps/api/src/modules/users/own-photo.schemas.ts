import { z } from 'zod';

/**
 * The multipart body of the photo routes (`PUT /me/photo`, `PUT /athletes/:id/photo`), for the
 * OpenAPI document only: the handler reads the one file part itself.
 */
export const putPhotoBodySchema = z.object({
  photo: z.file().describe('JPEG, PNG or WEBP, at most 5 MB; the type is read from the content'),
});

export const photoContentSchema = z.file().describe('The photo, served inline');
