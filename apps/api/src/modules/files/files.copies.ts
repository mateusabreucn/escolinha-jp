import type { PublicObject } from './files.public.js';

// Copying an image waits for its turn and then takes seconds, so it never happens inside a
// transaction (DEV-359). Only the transaction knows, under its locks, which copies it needs.

/** One copy a transaction needs. `key` is unique in the transaction; one source may have two. */
export interface CopyRequest {
  key: string;
  sourceFileId: string;
}

export interface MadeCopies {
  /** Rolls the transaction back, to run again with the copies made, unless they already are. */
  need(requests: readonly CopyRequest[]): void;
  /** The copy made for a request, now linked by this transaction; null when it was refused. */
  take(key: string): PublicObject | null;
}

class CopiesNeeded extends Error {
  constructor(readonly requests: readonly CopyRequest[]) {
    super('the transaction runs again once its image copies are made');
  }
}

/**
 * Runs `transaction`, which says with `need` which copies it wants. When some are missing it rolls
 * back, so no connection and no lock is held, `make` makes them one by one, and `transaction` runs
 * again **from the start**: every permission and state check is repeated after the wait. Each round
 * makes at least one copy that was missing, so it ends when no new image appears.
 *
 * Objects of copies that the committed transaction did not take, or of every copy when it fails,
 * are given to `discard`, which must not throw.
 */
export async function withMadeCopies<T>(
  {
    make,
    discard,
  }: {
    /** Makes one copy, or answers null when the image cannot have one. */
    make: (sourceFileId: string) => Promise<PublicObject | null>;
    discard: (objects: PublicObject[]) => Promise<void>;
  },
  transaction: (copies: MadeCopies) => Promise<T>,
): Promise<T> {
  const made = new Map<string, PublicObject | null>();
  const unused = (taken: ReadonlySet<string>) =>
    [...made].flatMap(([key, object]) => (object === null || taken.has(key) ? [] : [object]));

  async function untilNothingIsMissing(): Promise<{ result: T; taken: Set<string> }> {
    for (;;) {
      const taken = new Set<string>();
      try {
        const result = await transaction({
          need(requests) {
            const missing = requests.filter(({ key }) => !made.has(key));
            if (missing.length > 0) throw new CopiesNeeded(missing);
          },
          take(key) {
            const object = made.get(key);
            if (object === undefined) throw new Error('take() needs a copy that need() asked for');
            taken.add(key);
            return object;
          },
        });
        return { result, taken };
      } catch (error) {
        if (!(error instanceof CopiesNeeded)) throw error;
        for (const { key, sourceFileId } of error.requests) {
          made.set(key, await make(sourceFileId));
        }
      }
    }
  }

  let done: { result: T; taken: Set<string> };
  try {
    done = await untilNothingIsMissing();
  } catch (error) {
    await discard(unused(new Set()));
    throw error;
  }
  await discard(unused(done.taken));
  return done.result;
}
