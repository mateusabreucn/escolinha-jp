import { describe, expect, it, vi } from 'vitest';
import {
  fitWithin,
  ImageUnreadableError,
  resizeImage,
  type DecodedImage,
  type ImageEnv,
  type Size,
} from './image-resize';

describe('fitWithin', () => {
  it.each([
    ['a landscape photo', 4000, 3000, { width: 1024, height: 768 }],
    ['a portrait photo', 3000, 4000, { width: 768, height: 1024 }],
    ['a square photo', 2000, 2000, { width: 1024, height: 1024 }],
    ['a very wide photo, never below 1 px', 20000, 5, { width: 1024, height: 1 }],
  ])('scales %s so the longest side is 1024 px', (_name, width, height, expected) => {
    expect(fitWithin(width, height)).toEqual(expected);
  });

  it('does not enlarge a photo smaller than the limit', () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it('keeps a photo whose longest side is exactly the limit', () => {
    expect(fitWithin(1024, 500)).toEqual({ width: 1024, height: 500 });
    expect(fitWithin(500, 1024)).toEqual({ width: 500, height: 1024 });
  });
});

/** A fake browser: the decoded picture has `bitmap`'s size, and `encode` answers per type. */
function fakeEnv(
  bitmap: { width: number; height: number },
  encode: (type: string) => Blob | null = (type) => new Blob(['x'], { type }),
) {
  const close = vi.fn();
  const decoded: DecodedImage = { ...bitmap, close };
  const env: ImageEnv = {
    decode: vi.fn(() => Promise.resolve(decoded)),
    encode: vi.fn((_image: DecodedImage, _size: Size, type: string) =>
      Promise.resolve(encode(type)),
    ),
  };
  return { env, close };
}

const photo = (name = 'IMG_0001.HEIC.jpeg') => new File(['original'], name, { type: 'image/jpeg' });

describe('resizeImage', () => {
  it('draws the scaled size and answers a WEBP file with the extension in step', async () => {
    const { env, close } = fakeEnv({ width: 4000, height: 3000 });

    const result = await resizeImage(photo(), env);

    expect(env.encode).toHaveBeenCalledWith(
      expect.objectContaining({ width: 4000 }),
      { width: 1024, height: 768 },
      'image/webp',
      0.85,
    );
    expect(result.type).toBe('image/webp');
    expect(result.name).toBe('IMG_0001.HEIC.webp');
    expect(close).toHaveBeenCalled();
  });

  it('falls back to JPEG when the browser cannot encode WEBP (it answers another type)', async () => {
    const { env } = fakeEnv({ width: 800, height: 600 }, (type) =>
      type === 'image/webp' ? new Blob(['x'], { type: 'image/png' }) : new Blob(['x'], { type }),
    );

    const result = await resizeImage(photo('praia'), env);

    expect(result.type).toBe('image/jpeg');
    expect(result.name).toBe('praia.jpg');
  });

  it('throws ImageUnreadableError when the browser cannot read the image', async () => {
    const { env } = fakeEnv({ width: 1, height: 1 });
    vi.mocked(env.decode).mockRejectedValue(new Error('bad image'));

    await expect(resizeImage(photo(), env)).rejects.toBeInstanceOf(ImageUnreadableError);
  });

  it('throws ImageUnreadableError when no type can be encoded, and still frees the image', async () => {
    const { env, close } = fakeEnv({ width: 800, height: 600 }, () => null);

    await expect(resizeImage(photo(), env)).rejects.toBeInstanceOf(ImageUnreadableError);
    expect(close).toHaveBeenCalled();
  });

  it('throws ImageUnreadableError for an image with no pixels', async () => {
    const { env } = fakeEnv({ width: 0, height: 0 });

    await expect(resizeImage(photo(), env)).rejects.toBeInstanceOf(ImageUnreadableError);
  });
});
