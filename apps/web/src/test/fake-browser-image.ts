import { vi } from 'vitest';

/**
 * jsdom has no image decoder and no canvas, so the browser functions the resize uses are faked:
 * `createImageBitmap` answers a picture of the given size, and the canvas "encodes" `bytes` bytes
 * (a type other than JPEG becomes PNG when `webp` is false, as Safari does).
 */
export function fakeBrowserImage({
  width,
  height,
  bytes = 40_000,
  webp = true,
  unreadable = false,
}: {
  width: number;
  height: number;
  bytes?: number;
  webp?: boolean;
  unreadable?: boolean;
}) {
  const canvases: { width: number; height: number; type: string }[] = [];
  const bitmapOptions: unknown[] = [];
  Object.assign(globalThis, {
    createImageBitmap: (_file: Blob, options?: unknown) => {
      bitmapOptions.push(options);
      return unreadable
        ? Promise.reject(new DOMException('The source image could not be decoded.'))
        : Promise.resolve({ width, height, close: () => undefined });
    },
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ({ fillRect: () => undefined, drawImage: () => undefined }) as never,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
    this: HTMLCanvasElement,
    callback: BlobCallback,
    type?: string,
  ) {
    canvases.push({ width: this.width, height: this.height, type: type ?? '' });
    const answered = type === 'image/webp' && !webp ? 'image/png' : (type ?? 'image/png');
    callback(new Blob([new Uint8Array(bytes)], { type: answered }));
  });
  return { canvases, bitmapOptions };
}

/** For `afterEach`. Not `vi.unstubAllGlobals()`: that would also undo `useNativeMultipart`. */
export function restoreBrowserImage() {
  Reflect.deleteProperty(globalThis, 'createImageBitmap');
  vi.restoreAllMocks();
}
