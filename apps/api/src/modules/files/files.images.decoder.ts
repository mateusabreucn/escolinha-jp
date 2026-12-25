import { writeFileSync } from 'node:fs';
import { buffer } from 'node:stream/consumers';
import sharp, { type Metadata } from 'sharp';

// The program that decodes one image and ends (DEV-359). `files.images.process.ts` starts it: the
// job is the argument, the image comes in on the standard input and the answer leaves on the
// standard output. It runs from source in the tests, by Node alone, so it imports no other file of
// this app.

export type ImageMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface ImageJob {
  mimeType: ImageMimeType;
  /** `small` spends time to save bytes, `fast` writes a full-size image in little memory. */
  encoding: 'small' | 'fast';
  /** Longest side after the cut; without it the image keeps its size. */
  maxSide?: number;
  /** The longest side of the smallest image accepted; without it any size is. */
  minSide?: number;
}

export type ImageAnswer =
  | { outcome: 'done'; width: number; height: number }
  | { outcome: 'not_an_image' }
  | { outcome: 'too_small' }
  | { outcome: 'too_many_pixels'; pixels: number; limit: number };

/**
 * Most pixels the decoder will open, by how much memory the file takes to decode and turn. The API
 * container has 512 MB, and a file of a few hundred KB can hold any number of pixels. Measured
 * there, not guessed: raising one needs the measurement again (PR of DEV-359).
 */
const PIXEL_LIMITS = {
  /** Read line by line: what cameras write. About 3 bytes a pixel. */
  line: 40_000_000,
  /** The decoder holds the whole picture: up to 9 bytes a pixel. A 24-megapixel photo fits. */
  whole: 25_000_000,
  /** Whole, and with more or wider channels: up to 16 bytes a pixel. No camera writes these. */
  wholeAndWide: 12_500_000,
} as const;

const QUALITY = 85;

/** True when a WEBP holds its picture in a lossless chunk (`VP8L`); sharp does not tell. */
function isLosslessWebp(bytes: Buffer): boolean {
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const type = bytes.toString('latin1', offset, offset + 4);
    if (type === 'VP8L') return true;
    if (type === 'VP8 ') return false;
    const length = bytes.readUInt32LE(offset + 4);
    offset += 8 + length + (length % 2);
  }
  return false;
}

/** The pixel limit of one file. `isProgressive` is also true for a JPEG in several scans. */
function pixelLimit(
  mimeType: ImageMimeType,
  { isProgressive = false, channels, depth, hasAlpha }: Metadata,
  bytes: Buffer,
): number {
  let whole = isProgressive;
  let wide = false;
  switch (mimeType) {
    case 'image/jpeg':
      wide = channels === 4;
      break;
    case 'image/png':
      wide = depth === 'ushort';
      // 16 bits a channel weigh as much as a whole picture held, even read line by line.
      if (wide && !whole) return PIXEL_LIMITS.whole;
      break;
    case 'image/webp':
      whole = true;
      wide = hasAlpha || isLosslessWebp(bytes);
      break;
  }
  if (!whole) return PIXEL_LIMITS.line;
  return wide ? PIXEL_LIMITS.wholeAndWide : PIXEL_LIMITS.whole;
}

async function run(
  bytes: Buffer,
  { mimeType, encoding, maxSide, minSide }: ImageJob,
): Promise<{ answer: ImageAnswer; image?: Buffer }> {
  // Reads the header only, so any size is safe here and gets an answer that says it is too large.
  const meta = await sharp(bytes, { failOn: 'error', limitInputPixels: false }).metadata();
  const { width, height } = meta;
  if ((meta.pages ?? 1) > 1) return { answer: { outcome: 'not_an_image' } };
  const limit = pixelLimit(mimeType, meta, bytes);
  const pixels = width * height;
  if (pixels > limit) return { answer: { outcome: 'too_many_pixels', pixels, limit } };
  if (minSide !== undefined && Math.max(width, height) < minSide) {
    return { answer: { outcome: 'too_small' } };
  }

  const upright = sharp(bytes, { failOn: 'error', limitInputPixels: limit }).rotate();
  const sized =
    maxSide === undefined
      ? upright
      : upright.resize({
          width: maxSide,
          height: maxSide,
          fit: 'inside',
          withoutEnlargement: true,
        });
  // Convert wide-gamut / non-sRGB profiles to sRGB before dropping the ICC profile.
  const pipeline = sized.toColourspace('srgb');
  // The `fast` encoders are the ones that fit the API container at full size, 40 megapixels on one
  // CPU: without `optimiseCoding` a JPEG is written as it is decoded instead of being held whole
  // (383 MB become 156 MB for a turned photo), PNG level 6 takes 2 seconds where level 9 takes 34,
  // and WEBP effort 2 takes 2 where the default takes 9.
  const fast = encoding === 'fast';
  const encoded =
    mimeType === 'image/jpeg'
      ? pipeline.jpeg({ quality: QUALITY, optimiseCoding: !fast })
      : mimeType === 'image/png'
        ? pipeline.png(
            fast ? { compressionLevel: 6, adaptiveFiltering: true } : { compressionLevel: 9 },
          )
        : pipeline.webp({ quality: QUALITY, ...(fast && { effort: 2 }) });
  // No `withMetadata`: sharp then writes none of the input's metadata. The format stays the one
  // detected from the bytes.
  const { data, info } = await encoded.toBuffer({ resolveWithObject: true });
  return { answer: { outcome: 'done', width: info.width, height: info.height }, image: data };
}

try {
  // When the container runs out of memory the system ends this process, never the API.
  writeFileSync('/proc/self/oom_score_adj', '1000');
} catch {
  // Not Linux: there is no such choice to make.
}
sharp.cache(false);

const job = JSON.parse(process.argv[2] ?? '') as ImageJob;
const { answer, image } = await run(await buffer(process.stdin), job).catch(() => ({
  // A decoder error can quote the input; only the fixed refusal leaves this process.
  answer: { outcome: 'not_an_image' } as const,
  image: undefined,
}));
// One line with the answer, then the bytes of the image.
process.stdout.write(`${JSON.stringify(answer)}\n`);
if (image) process.stdout.write(image);
