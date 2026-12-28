import { describe, expect, it, vi } from 'vitest';
import { withMadeCopies } from './files.copies.js';
import type { PublicObject } from './files.public.js';

const objectOf = (id: string): PublicObject => ({
  storageKey: `copy-of-${id}`,
  purpose: 'post',
  mimeType: 'image/jpeg',
  sizeBytes: 1,
  sha256: id,
});
const request = (id: string) => ({ key: id, sourceFileId: id });

function maker() {
  const discarded: string[] = [];
  return {
    discarded,
    make: vi.fn((id: string) => Promise.resolve(id === 'refused' ? null : objectOf(id))),
    discard: (objects: PublicObject[]) => {
      discarded.push(...objects.map((object) => object.storageKey));
      return Promise.resolve();
    },
  };
}

describe('withMadeCopies', () => {
  it('runs once when nothing needs a copy', async () => {
    const copies = maker();
    const transaction = vi.fn(() => Promise.resolve('done'));
    await expect(withMadeCopies(copies, transaction)).resolves.toBe('done');
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(copies.make).not.toHaveBeenCalled();
  });

  it('runs again until nothing is missing, and makes each copy once', async () => {
    const copies = maker();
    let run = 0;
    const result = await withMadeCopies(copies, async (made) => {
      run += 1;
      // The second image appears while the copy of the first one is made.
      const needed = run === 1 ? ['a', 'refused'] : ['a', 'refused', 'b'];
      made.need(needed.map(request));
      return Promise.resolve(needed.map((id) => made.take(id)?.storageKey ?? null));
    });
    expect(result).toEqual(['copy-of-a', null, 'copy-of-b']);
    expect(run).toBe(3);
    expect(copies.make.mock.calls.flat()).toEqual(['a', 'refused', 'b']);
    expect(copies.discarded).toEqual([]);
  });

  it('discards the copies the last run no longer took', async () => {
    const copies = maker();
    let run = 0;
    await withMadeCopies(copies, async (made) => {
      run += 1;
      if (run === 1) made.need([request('a')]);
      return Promise.resolve();
    });
    expect(copies.discarded).toEqual(['copy-of-a']);
  });

  it('discards every copy when the transaction fails, taken or not', async () => {
    const copies = maker();
    const failure = new Error('the database is gone');
    await expect(
      withMadeCopies(copies, async (made) => {
        made.need([request('a'), request('b')]);
        made.take('a');
        return Promise.reject(failure);
      }),
    ).rejects.toBe(failure);
    expect(copies.discarded).toEqual(['copy-of-a', 'copy-of-b']);
  });

  it('discards the copies already made when a later one cannot be made', async () => {
    const copies = maker();
    copies.make.mockImplementation((id) =>
      id === 'b' ? Promise.reject(new Error('lost')) : Promise.resolve(objectOf(id)),
    );
    await expect(
      withMadeCopies(copies, async (made) => {
        made.need([request('a'), request('b')]);
        return Promise.resolve();
      }),
    ).rejects.toThrow('lost');
    expect(copies.discarded).toEqual(['copy-of-a']);
  });
});
