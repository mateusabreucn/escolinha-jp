import { spawn, type ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import { corruptJpeg, plainImage } from '../../../test/helpers/images.js';
import { HttpError } from '../../http/errors.js';
import { processPrivateImage, processPublicImage } from './files.images.js';

// The memory of an image never belongs to the API's own process (DEV-359): each one is decoded in
// a process of its own, which gives everything back when it ends and dies alone if it dies.

const started = vi.hoisted((): ChildProcess[] => []);
const isAlive = ({ exitCode, signalCode }: ChildProcess) => (exitCode ?? signalCode) === null;

vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  return {
    ...actual,
    spawn: ((...args: Parameters<typeof spawn>) => {
      const child = actual.spawn(...args);
      started.push(child);
      return child;
    }) as typeof spawn,
  };
});

const MB = 1024 * 1024;
/** 24.9 megapixels in several scans: about 220 MB while it is decoded and turned. */
const large = await plainImage('jpeg multi-scan', 5760, 4320);
const small = await plainImage('jpeg', 300, 200);

/** The process of an image that is being worked on now. */
async function running(): Promise<ChildProcess> {
  await vi.waitFor(() => expect(started.at(-1)?.pid).toBeDefined(), { timeout: 5000, interval: 5 });
  return started.at(-1)!;
}

describe('the memory of an image', () => {
  it('stays out of the API process', async () => {
    const before = process.memoryUsage().rss;
    let most = before;
    const timer = setInterval(() => (most = Math.max(most, process.memoryUsage().rss)), 5);

    const out = await processPrivateImage(large, 'athlete_photo');

    clearInterval(timer);
    expect(out).toMatchObject({ width: 5760, height: 4320 });
    expect((most - before) / MB).toBeLessThan(80);
  });

  it('is the first the system takes back, and its process is not given the secrets', async () => {
    vi.stubEnv('DATABASE_URL', 'postgres://secret');
    const before = started.length;
    const work = processPrivateImage(large, 'athlete_photo');
    await vi.waitFor(() => expect(started.length).toBe(before + 1), { timeout: 5000 });
    const { pid } = await running();
    await vi.waitFor(
      async () => expect(await readFile(`/proc/${pid}/oom_score_adj`, 'utf8')).toBe('1000\n'),
      { timeout: 5000, interval: 5 },
    );
    expect(await readFile(`/proc/${pid}/environ`, 'utf8')).not.toContain('secret');
    await work;
    vi.unstubAllEnvs();
  });

  it('that is lost with its process fails that image only', async () => {
    const before = started.length;
    const lost = processPrivateImage(large, 'athlete_photo');
    const next = processPublicImage(small, 'post');
    await vi.waitFor(() => expect(started.length).toBe(before + 1), { timeout: 5000 });
    (await running()).kill('SIGKILL');

    const error = await lost.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    // Not the sender's mistake: the answer is a 500, not a refusal of the file.
    expect(error).not.toBeInstanceOf(HttpError);
    await expect(next).resolves.toMatchObject({ mimeType: 'image/jpeg', width: 300, height: 200 });
  });

  it('is given back whatever the answer: no process is left', async () => {
    await processPrivateImage(small, 'post_image');
    await processPrivateImage(await corruptJpeg(), 'post_image').catch(() => undefined);
    expect(started.length).toBeGreaterThanOrEqual(2);
    expect(started.filter(isAlive)).toEqual([]);
  });

  it('is never there twice: one image at a time, private and public together', async () => {
    const corrupt = await corruptJpeg();
    const before = started.length;
    const work = Promise.all([
      processPrivateImage(small, 'athlete_photo'),
      processPublicImage(small, 'post'),
      processPrivateImage(corrupt, 'post_image').catch(() => undefined),
      processPublicImage(small, 'hero'),
    ]);
    let most = 0;
    const timer = setInterval(() => (most = Math.max(most, started.filter(isAlive).length)), 1);

    await work;

    clearInterval(timer);
    expect(started.length).toBe(before + 4);
    expect(most).toBe(1);
  });
});
