import type { MultipartFile, MultipartValue } from '@fastify/multipart';
import type { FastifyRequest } from 'fastify';
import { HttpError } from '../../http/errors.js';
import { ruleFor, tooLargeMessage } from '../files/files.rules.js';
import { MAX_ENROLLMENT_FILES } from './enrollments.schemas.js';
import { invalidSubmission, type Submission } from './enrollments.service.js';

const KB = 1024;
const MB = 1024 * KB;

/** M4-D2: the snapshot part. */
export const MAX_SNAPSHOT_BYTES = 64 * KB;
/** M4-D3: every file of one submission together. */
export const MAX_TOTAL_FILE_BYTES = 30 * MB;

/**
 * The most public submissions the API reads at the same time, across every client. Each one holds
 * its files in memory until every check passes (up to 30 MB of files, about 30–40 MB with the
 * parser's buffers), and the API container runs with `mem_limit: 512m`. Three keep the worst case
 * near 120 MB. The per-IP rate limit alone doesn't bound this: one IP may hold 10 uploads open.
 */
export const MAX_CONCURRENT_SUBMISSIONS = 3;

/** A counter of submissions being read. Take a slot before reading the body; release it in `finally`. */
export class SubmissionSlots {
  private inUse = 0;

  constructor(private readonly capacity: number) {}

  /** Takes a slot, or answers false when every slot is taken. */
  tryAcquire(): boolean {
    if (this.inUse >= this.capacity) return false;
    this.inUse += 1;
    return true;
  }

  release(): void {
    if (this.inUse === 0) throw new Error('SubmissionSlots released more often than acquired');
    this.inUse -= 1;
  }
}

const DOCUMENT_RULE = ruleFor('enrollment_document');

const tooManyFiles = () =>
  new HttpError(400, 'too_many_files', `Envie no máximo ${MAX_ENROLLMENT_FILES} arquivos.`);
const fileTooLarge = () => new HttpError(400, 'file_too_large', tooLargeMessage(DOCUMENT_RULE));
const filesTooLarge = () =>
  new HttpError(
    400,
    'files_too_large',
    `Os arquivos passam do limite de ${MAX_TOTAL_FILE_BYTES / MB} MB no total.`,
  );

/**
 * Reads the multipart body of `POST /public/enrollments`. The convention (M4-D3):
 *
 * - `snapshot`: the form as JSON text, exactly once, at most 64 KB;
 * - `website`: the honeypot, absent or empty;
 * - up to 6 `documents` file parts and one `documentTypeIds` text part per file: the n-th
 *   `documentTypeIds` part is the type of the n-th `documents` part. The order of the parts
 *   otherwise doesn't matter (the generated client sends the fields in the order of the object).
 *
 * Any other part or a count mismatch is a 400. Each file is read into memory within 10 MB, and all
 * of them within 30 MB, so nothing reaches the storage before the whole request has passed every
 * check. The rate limit (10 per hour per IP) bounds how many such buffers one client can hold.
 */
export async function readSubmission(request: FastifyRequest): Promise<Submission> {
  let snapshotText: string | undefined;
  let honeypot = '';
  const typeIds: string[] = [];
  const files: { filename: string; bytes: Buffer }[] = [];
  let total = 0;

  try {
    const parts = request.parts({
      limits: {
        fieldSize: MAX_SNAPSHOT_BYTES,
        // snapshot, website and one type per file.
        fields: 2 + MAX_ENROLLMENT_FILES,
        files: MAX_ENROLLMENT_FILES,
        parts: 2 + 2 * MAX_ENROLLMENT_FILES,
      },
    });
    for await (const part of parts) {
      if (part.type === 'file') {
        if (part.fieldname !== 'documents') throw invalidSubmission();
        const bytes = await readFile(part, total);
        total += bytes.length;
        files.push({ filename: part.filename, bytes });
        continue;
      }
      readField(part);
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if ((error as { code?: unknown }).code === 'FST_FILES_LIMIT') throw tooManyFiles();
    // Malformed multipart, a parser limit or a body that is not multipart at all.
    request.log.debug({ code: (error as { code?: unknown }).code }, 'enrollment body refused');
    throw invalidSubmission();
  }

  function readField(part: MultipartValue) {
    if (part.valueTruncated || part.fieldnameTruncated) throw invalidSubmission();
    const value = typeof part.value === 'string' ? part.value : JSON.stringify(part.value);
    switch (part.fieldname) {
      case 'snapshot':
        if (snapshotText !== undefined) throw invalidSubmission();
        snapshotText = value;
        return;
      case 'website':
        honeypot += value;
        return;
      case 'documentTypeIds':
        typeIds.push(value);
        return;
      default:
        throw invalidSubmission();
    }
  }

  // M4-D2: people never see the honeypot, so anything typed in it is a bot.
  if (honeypot.trim() !== '' || snapshotText === undefined) throw invalidSubmission();
  if (typeIds.length !== files.length) throw invalidSubmission();

  let snapshot: unknown;
  try {
    snapshot = JSON.parse(snapshotText);
  } catch {
    throw invalidSubmission();
  }

  return {
    snapshot,
    documents: files.map((file, index) => ({
      documentTypeId: typeIds[index] ?? '',
      filename: file.filename,
      bytes: file.bytes,
    })),
  };
}

/** One file into memory, refusing as soon as it passes 10 MB or the total passes 30 MB. */
async function readFile(part: MultipartFile, alreadyRead: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of part.file as AsyncIterable<Buffer>) {
    size += chunk.length;
    // Leaving the loop destroys the stream: the rest of the file is never read.
    if (size > DOCUMENT_RULE.maxBytes) throw fileTooLarge();
    if (alreadyRead + size > MAX_TOTAL_FILE_BYTES) throw filesTooLarge();
    chunks.push(chunk);
  }
  // The parser stops a file at its own cap, just above 10 MB.
  if (part.file.truncated) throw fileTooLarge();
  return Buffer.concat(chunks, size);
}
