import type { MultipartFile } from '@fastify/multipart';
import type { FastifyRequest } from 'fastify';
import { HttpError } from '../../http/errors.js';
import { ruleFor, tooLargeMessage } from '../files/files.rules.js';

const DOCUMENT_RULE = ruleFor('athlete_document');

/**
 * The most documents the API reads at the same time, across every user. Each upload holds up to
 * 10 MB in memory here and again in the files module until it passes every check (about 25 MB at
 * its peak), and the API container runs with `mem_limit: 512m`. Like the photo and public form
 * caps (MAX_CONCURRENT_PHOTO_UPLOADS, MAX_CONCURRENT_SUBMISSIONS), so one logged-in user's
 * parallel uploads can't exhaust it.
 */
export const MAX_CONCURRENT_DOCUMENT_UPLOADS = 3;

/** A UUID is 36 characters; anything much longer is not a type id. */
const MAX_FIELD_BYTES = 100;

/** A document read from the request into memory, within the limit; its type not yet checked. */
export interface DocumentUpload {
  /** As sent; the service validates it against the catalog. */
  documentTypeId: string;
  filename: string;
  bytes: Buffer;
}

export const invalidDocument = () =>
  new HttpError(400, 'invalid_document', 'Escolha o tipo de documento e envie um arquivo.');
const documentTooLarge = () => new HttpError(400, 'file_too_large', tooLargeMessage(DOCUMENT_RULE));

/**
 * Reads the multipart body of `POST /athletes/:id/documents`: exactly one text part
 * `documentTypeId` and one file part `file`, in either order. Anything else (another part, a
 * second file, a body that is not multipart) is a 400 `invalid_document`. The file is read into
 * memory and refused as soon as it passes the document limit (10 MB, M4-D5), so nothing reaches
 * the storage before the whole body has been read. The type is checked afterwards, from the
 * content, by the files module.
 */
export async function readDocument(request: FastifyRequest): Promise<DocumentUpload> {
  let documentTypeId: string | undefined;
  let file: { filename: string; bytes: Buffer } | undefined;
  try {
    const parts = request.parts({
      limits: { files: 1, fields: 1, parts: 2, fieldSize: MAX_FIELD_BYTES },
    });
    for await (const part of parts) {
      if (part.type === 'file') {
        if (part.fieldname !== 'file' || file !== undefined) throw invalidDocument();
        file = { filename: part.filename, bytes: await readWithinLimit(part) };
      } else {
        if (part.fieldname !== 'documentTypeId' || documentTypeId !== undefined) {
          throw invalidDocument();
        }
        if (part.valueTruncated || typeof part.value !== 'string') throw invalidDocument();
        documentTypeId = part.value;
      }
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    // Malformed multipart, a parser limit (a third part) or a body that is not multipart at all.
    request.log.debug({ code: (error as { code?: unknown }).code }, 'document body refused');
    throw invalidDocument();
  }
  if (documentTypeId === undefined || file === undefined) throw invalidDocument();
  return { documentTypeId, ...file };
}

async function readWithinLimit(part: MultipartFile): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of part.file as AsyncIterable<Buffer>) {
    size += chunk.length;
    // Leaving the loop destroys the stream: the rest of the file is never read.
    if (size > DOCUMENT_RULE.maxBytes) throw documentTooLarge();
    chunks.push(chunk);
  }
  // The parser stops a file at its own cap, above the document limit.
  if (part.file.truncated) throw documentTooLarge();
  return Buffer.concat(chunks, size);
}
