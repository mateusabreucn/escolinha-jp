import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { afterAll, beforeAll, vi } from 'vitest';

/** Node's own `FormData` class, which jsdom's environment hides behind its own. */
async function nodeFormData(): Promise<typeof FormData> {
  const form = await new Response('a=1', {
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
  }).formData();
  return form.constructor as typeof FormData;
}

/**
 * Lets a test send a real multipart body through the generated client and read it back in an MSW
 * handler. jsdom's `FormData`, `File` and `Blob` are not the ones Node's `fetch` understands (the
 * body would arrive as the text "[object FormData]"), so for the file's tests the globals are
 * swapped for Node's. Call it once at the top of the file.
 */
export function useNativeMultipart() {
  beforeAll(async () => {
    vi.stubGlobal('FormData', await nodeFormData());
    vi.stubGlobal('File', NodeFile);
    vi.stubGlobal('Blob', NodeBlob);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });
}
