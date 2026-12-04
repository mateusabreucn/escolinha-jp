import type { MultipartFile } from '@fastify/multipart';
import { MAX_JUSTIFICATION_REASON_LENGTH } from '@escolinha/shared';
import type { FastifyRequest } from 'fastify';
import { HttpError } from '../../http/errors.js';
import { ruleFor, tooLargeMessage } from '../files/files.rules.js';

const RULE = ruleFor('attendance_justification');

/**
 * The most justifications the API reads at the same time, across every user: each holds up to
 * 10 MB in memory here and again in the files module, under the API's 512 MB (as
 * MAX_CONCURRENT_DOCUMENT_UPLOADS for documents).
 */
export const MAX_CONCURRENT_JUSTIFICATION_UPLOADS = 3;

/** The text parts the form may carry. */
const FIELDS = ['fromDate', 'toDate', 'reason'] as const;
type Field = (typeof FIELDS)[number];

/**
 * Room for a reason of 1000 characters: the length counts UTF-16 units, each at most 3 bytes in
 * UTF-8, and a line break sent as CRLF takes 2.
 */
const MAX_FIELD_BYTES = MAX_JUSTIFICATION_REASON_LENGTH * 4;

/** A justification read from the request: fields as sent (not yet validated) and the file, if any. */
export interface JustificationUpload {
  fields: Partial<Record<Field, string>>;
  file: { filename: string; bytes: Buffer } | null;
}

/** pt-BR; never names a value that was sent (the reason is health tier). */
export const invalidJustification = () =>
  new HttpError(
    400,
    'invalid_justification',
    `Informe a data inicial, a data final e um motivo de até ${MAX_JUSTIFICATION_REASON_LENGTH} caracteres.`,
  );
const fileTooLarge = () => new HttpError(400, 'file_too_large', tooLargeMessage(RULE));

const isField = (name: string): name is Field => (FIELDS as readonly string[]).includes(name);

/**
 * Reads the multipart body of `POST /athletes/:id/attendance/justifications`: the text parts
 * `fromDate`, `toDate` and `reason`, each at most once, and at most one file part `file`, in any
 * order. Another part, a repeated one or a body that is not multipart is a 400
 * `invalid_justification`. Browsers send the line breaks of a text part as CRLF: they are read as
 * `\n`, so the reason is validated and stored as the panel counts it. The file is read into memory
 * and refused as soon as it passes the limit (10 MB), so nothing reaches the storage before the
 * whole body has been read; its type is checked afterwards, from the content, by the files module.
 * A file part with no name and no content (an empty file input) counts as no file.
 */
export async function readJustification(request: FastifyRequest): Promise<JustificationUpload> {
  const fields: Partial<Record<Field, string>> = {};
  let file: JustificationUpload['file'] | undefined;
  try {
    const parts = request.parts({
      limits: {
        files: 1,
        fields: FIELDS.length,
        parts: FIELDS.length + 1,
        fieldSize: MAX_FIELD_BYTES,
      },
    });
    for await (const part of parts) {
      if (part.type === 'file') {
        if (part.fieldname !== 'file' || file !== undefined) throw invalidJustification();
        const bytes = await readWithinLimit(part);
        file =
          part.filename === '' && bytes.length === 0 ? null : { filename: part.filename, bytes };
      } else {
        const name = part.fieldname;
        if (!isField(name) || fields[name] !== undefined) throw invalidJustification();
        if (part.valueTruncated || typeof part.value !== 'string') throw invalidJustification();
        fields[name] = part.value.replaceAll('\r\n', '\n');
      }
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    // Malformed multipart, a parser limit or a body that is not multipart at all. Only the code is
    // logged: the parts may hold the reason.
    request.log.debug({ code: (error as { code?: unknown }).code }, 'justification body refused');
    throw invalidJustification();
  }
  return { fields, file: file ?? null };
}

async function readWithinLimit(part: MultipartFile): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of part.file as AsyncIterable<Buffer>) {
    size += chunk.length;
    // Leaving the loop destroys the stream: the rest of the file is never read.
    if (size > RULE.maxBytes) throw fileTooLarge();
    chunks.push(chunk);
  }
  // The parser stops a file at its own cap, above this limit.
  if (part.file.truncated) throw fileTooLarge();
  return Buffer.concat(chunks, size);
}
