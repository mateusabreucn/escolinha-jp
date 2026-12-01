import type { MultipartFile } from '@fastify/multipart';
import type { FastifyRequest } from 'fastify';
import { HttpError } from '../../http/errors.js';
import { ruleFor, tooLargeMessage } from '../files/files.rules.js';

const PDF_RULE = ruleFor('training_pdf');

/**
 * The most training PDFs the API reads at the same time, across every user. Each upload holds up
 * to 10 MB in memory here and again in the files module until it passes every check, and the API
 * container runs with `mem_limit: 512m`. Like the photo and document caps.
 */
export const MAX_CONCURRENT_PDF_UPLOADS = 3;

/** A PDF read from the request into memory, within the limit; its type not yet checked. */
export interface PdfUpload {
  filename: string;
  bytes: Buffer;
}

export const invalidPdf = () =>
  new HttpError(400, 'invalid_pdf', 'Envie o treino em um arquivo PDF.');
/** 413, as the issue's test plan asks (the M4 uploads answer 400 for the same code). */
const pdfTooLarge = () => new HttpError(413, 'file_too_large', tooLargeMessage(PDF_RULE));

/**
 * Reads the multipart body of `PUT /trainings/:id/pdf`: exactly one part, a file named `file`.
 * Anything else (another part, a second file, a body that is not multipart) is a 400
 * `invalid_pdf`. The file is refused as soon as it passes 10 MB (M5-D15), so nothing reaches the
 * storage before the whole body has been read. The type is checked afterwards, from the content,
 * by the files module.
 */
export async function readPdf(request: FastifyRequest): Promise<PdfUpload> {
  let pdf: PdfUpload | undefined;
  try {
    const parts = request.parts({ limits: { files: 1, fields: 0, parts: 1 } });
    for await (const part of parts) {
      if (part.type !== 'file' || part.fieldname !== 'file' || pdf !== undefined) {
        throw invalidPdf();
      }
      pdf = { filename: part.filename, bytes: await readWithinLimit(part) };
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    // Malformed multipart, a parser limit (a second part) or a body that is not multipart at all.
    request.log.debug({ code: (error as { code?: unknown }).code }, 'training pdf body refused');
    throw invalidPdf();
  }
  if (pdf === undefined) throw invalidPdf();
  return pdf;
}

async function readWithinLimit(part: MultipartFile): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of part.file as AsyncIterable<Buffer>) {
    size += chunk.length;
    // Leaving the loop destroys the stream: the rest of the file is never read.
    if (size > PDF_RULE.maxBytes) throw pdfTooLarge();
    chunks.push(chunk);
  }
  // The parser stops a file at its own cap, just above the limit.
  if (part.file.truncated) throw pdfTooLarge();
  return Buffer.concat(chunks, size);
}
