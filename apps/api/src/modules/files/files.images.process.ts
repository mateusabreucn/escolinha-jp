import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { ImageAnswer, ImageJob } from './files.images.decoder.js';

// Decoding a photo takes up to half of the API container's 512 MB, and the allocator keeps part of
// it after each one: in the API's own process a few dozen photos in a row were enough to end it
// (DEV-359). A process for each image gives everything back when it ends.

/** `.ts` in the tests and in `pnpm dev`, where Node removes the types itself; `.js` when built. */
const DECODER = fileURLToPath(
  new URL(
    `./files.images.decoder${import.meta.url.endsWith('.ts') ? '.ts' : '.js'}`,
    import.meta.url,
  ),
);

/** Far more than the slowest accepted image takes: a decoder that hangs must not stop the queue. */
const TIMEOUT_MS = 120_000;

/**
 * Runs one job on `bytes` in a process that ends with it. It is given no environment variable: the
 * program that reads a stranger's file has no use for the API's secrets. That is not a sandbox, it
 * runs as the same user. Rejects when the process is lost (killed
 * for memory, crashed, timed out): the caller is alive and the next image is not affected.
 */
export function runImageJob(
  bytes: Buffer,
  job: ImageJob,
): Promise<{ answer: ImageAnswer; image: Buffer }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [DECODER, JSON.stringify(job)], {
      env: {},
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: TIMEOUT_MS,
      killSignal: 'SIGKILL',
    });
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (code !== 0) {
        reject(new Error(`The image decoder ended with ${signal ?? `code ${code}`}`));
        return;
      }
      const output = Buffer.concat(chunks);
      const end = output.indexOf('\n');
      resolve({
        answer: JSON.parse(output.toString('utf8', 0, end)) as ImageAnswer,
        image: output.subarray(end + 1),
      });
    });
    // A process that ends early closes its input; `close` above tells what happened.
    child.stdin.on('error', () => undefined);
    child.stdin.end(bytes);
  });
}
