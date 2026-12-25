import type { MultipartFile } from '@fastify/multipart';
import type { FastifyRequest } from 'fastify';
import { HttpError } from '../../http/errors.js';
import { ruleFor, tooLargeMessage } from '../files/files.rules.js';
import type { PhotoUpload } from './own-photo.service.js';

const PHOTO_RULE = ruleFor('athlete_photo');

/**
 * The most photos the API reads at the same time, across every user and both photo routes (the
 * account's and the athlete profile's share one counter, made in `app.ts`). Each upload holds up to
 * 5 MB in memory here and again in the files module, and the API container runs with
 * `mem_limit: 512m`. Decoding takes far more, so the files module does it for one image at a time
 * (`files.images.ts`). Like the public form's cap
 * (MAX_CONCURRENT_SUBMISSIONS), so one logged-in user's parallel uploads can't exhaust it.
 */
export const MAX_CONCURRENT_PHOTO_UPLOADS = 3;

export const invalidPhoto = () =>
  new HttpError(400, 'invalid_photo', 'Envie uma foto em JPEG, PNG ou WEBP.');
const photoTooLarge = () => new HttpError(400, 'file_too_large', tooLargeMessage(PHOTO_RULE));

/**
 * Reads the multipart body of `PUT /me/photo` and `PUT /athletes/:id/photo`: exactly one part, a
 * file named `photo`. Anything else (another part, a second file, a body that is not multipart) is
 * a 400 `invalid_photo`. The file is read into memory and refused as soon as it passes the photo limit
 * (5 MB, M4-D5), so nothing reaches the storage before the whole body has been read. The type is
 * checked afterwards, from the content, by the files module.
 */
export async function readPhoto(request: FastifyRequest): Promise<PhotoUpload> {
  let photo: PhotoUpload | undefined;
  try {
    const parts = request.parts({ limits: { files: 1, fields: 0, parts: 1 } });
    for await (const part of parts) {
      if (part.type !== 'file' || part.fieldname !== 'photo' || photo !== undefined) {
        throw invalidPhoto();
      }
      photo = { filename: part.filename, bytes: await readWithinLimit(part) };
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    // Malformed multipart, a parser limit (a second part) or a body that is not multipart at all.
    request.log.debug({ code: (error as { code?: unknown }).code }, 'photo body refused');
    throw invalidPhoto();
  }
  if (photo === undefined) throw invalidPhoto();
  return photo;
}

async function readWithinLimit(part: MultipartFile): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of part.file as AsyncIterable<Buffer>) {
    size += chunk.length;
    // Leaving the loop destroys the stream: the rest of the file is never read.
    if (size > PHOTO_RULE.maxBytes) throw photoTooLarge();
    chunks.push(chunk);
  }
  // The parser stops a file at its own cap, above the photo limit.
  if (part.file.truncated) throw photoTooLarge();
  return Buffer.concat(chunks, size);
}
