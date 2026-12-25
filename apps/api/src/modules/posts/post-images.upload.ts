import type { MultipartFile } from '@fastify/multipart';
import { POST_IMAGE_CAPTION_MAX_LENGTH, POST_MAX_IMAGES } from '@escolinha/shared';
import type { FastifyRequest } from 'fastify';
import { HttpError } from '../../http/errors.js';
import { ruleFor, tooLargeMessage } from '../files/files.rules.js';

const POST_IMAGE_RULE = ruleFor('post_image');

/**
 * Maximum concurrent post image uploads across the process. Each upload holds up to 5 MB in memory
 * here and in `files` until validated, protecting the 512 MB API container.
 */
export const MAX_CONCURRENT_POST_IMAGE_UPLOADS = 3;

/** Generous UTF-8 byte cap for a 200-char caption (up to 4 bytes per code point). */
const MAX_FIELD_BYTES = 2048;

export interface PostImageUpload {
  filename: string;
  bytes: Buffer;
  caption: string | null;
  position?: number | undefined;
}

export const invalidPostImage = () =>
  new HttpError(400, 'invalid_image', 'Envie uma imagem em JPEG, PNG ou WEBP.');

const imageTooLarge = () => new HttpError(413, 'file_too_large', tooLargeMessage(POST_IMAGE_RULE));

const invalidField = (message: string) => new HttpError(400, 'validation_failed', message);

function parseCaption(raw: string): string | null {
  if (raw.includes('\0')) {
    throw invalidField('A legenda contém caracteres inválidos.');
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > POST_IMAGE_CAPTION_MAX_LENGTH) {
    throw invalidField(`A legenda pode ter no máximo ${POST_IMAGE_CAPTION_MAX_LENGTH} caracteres.`);
  }
  return trimmed;
}

function parsePosition(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;
  if (!/^\d+$/.test(trimmed)) {
    throw invalidField('A posição da imagem deve ser um número inteiro entre 0 e 5.');
  }
  const value = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(value) || value < 0 || value >= POST_MAX_IMAGES) {
    throw invalidField('A posição da imagem deve ser um número inteiro entre 0 e 5.');
  }
  return value;
}

/**
 * Reads the multipart body of `PUT /posts/:id/images`: one required file part `file`, plus
 * optional text parts `caption` (<= 200 chars) and `position` (integer 0..5). Refuses oversized
 * uploads with 413 `file_too_large` as soon as the 5 MB cap is crossed; MIME type is verified from
 * magic bytes by `files.prepareUpload`.
 */
export async function readPostImage(request: FastifyRequest): Promise<PostImageUpload> {
  let file: { filename: string; bytes: Buffer } | undefined;
  let caption: string | null = null;
  let seenCaption = false;
  let position: number | undefined;
  let seenPosition = false;

  try {
    const parts = request.parts({
      limits: { files: 1, fields: 2, parts: 3, fieldSize: MAX_FIELD_BYTES },
    });
    for await (const part of parts) {
      if (part.type === 'file') {
        if (part.fieldname !== 'file' || file !== undefined) throw invalidPostImage();
        file = { filename: part.filename, bytes: await readWithinLimit(part) };
      } else if (part.fieldname === 'caption') {
        if (seenCaption || part.valueTruncated || typeof part.value !== 'string') {
          throw invalidField(
            `A legenda pode ter no máximo ${POST_IMAGE_CAPTION_MAX_LENGTH} caracteres.`,
          );
        }
        seenCaption = true;
        caption = parseCaption(part.value);
      } else if (part.fieldname === 'position') {
        if (seenPosition || part.valueTruncated || typeof part.value !== 'string') {
          throw invalidField('A posição da imagem deve ser um número inteiro entre 0 e 5.');
        }
        seenPosition = true;
        position = parsePosition(part.value);
      } else {
        throw invalidPostImage();
      }
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    request.log.debug({ code: (error as { code?: unknown }).code }, 'post image body refused');
    throw invalidPostImage();
  }

  if (file === undefined) throw invalidPostImage();
  return { ...file, caption, position };
}

async function readWithinLimit(part: MultipartFile): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of part.file as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > POST_IMAGE_RULE.maxBytes) throw imageTooLarge();
    chunks.push(chunk);
  }
  if (part.file.truncated) throw imageTooLarge();
  return Buffer.concat(chunks, size);
}
