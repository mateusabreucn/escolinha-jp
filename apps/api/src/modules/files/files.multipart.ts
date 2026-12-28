import type { MultipartFile } from '@fastify/multipart';
import type { FastifyRequest } from 'fastify';
import { HttpError } from '../../http/errors.js';
import { ruleFor, tooLargeMessage, type FileKind, type KindRule } from './files.rules.js';

/** One file read from the request into memory, within its kind's size limit; type not checked. */
export interface ReadFile {
  filename: string;
  bytes: Buffer;
}

const fileTooLarge = (rule: KindRule) =>
  new HttpError(400, 'file_too_large', tooLargeMessage(rule));

async function readWithinLimit(part: MultipartFile, rule: KindRule): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of part.file as AsyncIterable<Buffer>) {
    size += chunk.length;
    // Leaving the loop destroys the stream: the rest of the file is never read.
    if (size > rule.maxBytes) throw fileTooLarge(rule);
    chunks.push(chunk);
  }
  // The parser stops a file at its own cap, just above the largest limit.
  if (part.file.truncated) throw fileTooLarge(rule);
  return Buffer.concat(chunks, size);
}

/**
 * Reads a multipart body made of exactly one part, a file named `file`, refusing it as soon as it
 * passes the size limit of `kind` (400 `file_too_large`). Anything else (another part, a second
 * file, a body that is not multipart) answers `invalid()`. The type is checked afterwards, from the
 * content, by `storeUpload` or `prepareUpload`. Read before any transaction, so a slow upload holds no connection.
 */
export async function readSingleFile(
  request: FastifyRequest,
  kind: FileKind,
  invalid: () => HttpError,
): Promise<ReadFile> {
  const rule = ruleFor(kind);
  let read: ReadFile | undefined;
  try {
    const parts = request.parts({ limits: { files: 1, fields: 0, parts: 1 } });
    for await (const part of parts) {
      if (part.type !== 'file' || part.fieldname !== 'file' || read !== undefined) {
        throw invalid();
      }
      read = { filename: part.filename, bytes: await readWithinLimit(part, rule) };
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    // Malformed multipart, a parser limit (a second part) or a body that is not multipart at all.
    request.log.debug({ code: (error as { code?: unknown }).code }, 'upload body refused');
    throw invalid();
  }
  if (read === undefined) throw invalid();
  return read;
}
