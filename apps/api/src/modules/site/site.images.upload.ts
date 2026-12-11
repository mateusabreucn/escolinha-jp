import type { MultipartFile } from '@fastify/multipart';
import type { FastifyRequest } from 'fastify';
import { HttpError } from '../../http/errors.js';
import { SITE_IMAGE_PURPOSES, type SitePurpose } from '../files/files.images.js';
import { ruleFor, tooLargeMessage } from '../files/files.rules.js';

const RULE = ruleFor('site_image');

/**
 * The most site image uploads the API reads at once. Each holds up to 5 MB, plus the decoded image
 * while it is re-encoded, and the API container runs with 512 MB.
 */
export const MAX_CONCURRENT_SITE_IMAGE_UPLOADS = 3;

export interface SiteImageUpload {
  bytes: Buffer;
  purpose: SitePurpose;
}

const invalidUpload = () =>
  new HttpError(400, 'invalid_image', 'Envie uma imagem em JPEG, PNG ou WEBP e a finalidade dela.');
const invalidPurpose = () =>
  new HttpError(400, 'validation_failed', 'A finalidade da imagem não é válida.');
const imageTooLarge = () => new HttpError(413, 'file_too_large', tooLargeMessage(RULE));

async function readWithinLimit(part: MultipartFile): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of part.file as AsyncIterable<Buffer>) {
    size += chunk.length;
    // Leaving the loop destroys the stream: the rest of the file is never read.
    if (size > RULE.maxBytes) throw imageTooLarge();
    chunks.push(chunk);
  }
  // The parser stops a file at its own cap, just above the largest limit.
  if (part.file.truncated) throw imageTooLarge();
  return Buffer.concat(chunks, size);
}

/**
 * Reads the multipart body of `POST /site/images`: exactly one file part `file` (within 5 MB, else
 * 413 `file_too_large`) and one text part `purpose`. Anything else (another part, a repeated part,
 * a body that is not multipart) is a 400. The client's file name and declared type are dropped:
 * the type is detected from the bytes later and the name is never kept.
 */
export async function readSiteImage(request: FastifyRequest): Promise<SiteImageUpload> {
  let bytes: Buffer | undefined;
  let purpose: string | undefined;
  try {
    const parts = request.parts({ limits: { files: 1, fields: 1, parts: 2, fieldSize: 64 } });
    for await (const part of parts) {
      if (part.type === 'file') {
        if (part.fieldname !== 'file' || bytes !== undefined) throw invalidUpload();
        bytes = await readWithinLimit(part);
      } else {
        if (part.fieldname !== 'purpose' || purpose !== undefined) throw invalidUpload();
        if (part.valueTruncated || typeof part.value !== 'string') throw invalidPurpose();
        purpose = part.value;
      }
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    // Malformed multipart, a parser limit (a third part) or a body that is not multipart at all.
    request.log.debug({ code: (error as { code?: unknown }).code }, 'site image body refused');
    throw invalidUpload();
  }
  if (bytes === undefined || purpose === undefined) throw invalidUpload();
  if (!(SITE_IMAGE_PURPOSES as readonly string[]).includes(purpose)) throw invalidPurpose();
  return { bytes, purpose: purpose as SitePurpose };
}
