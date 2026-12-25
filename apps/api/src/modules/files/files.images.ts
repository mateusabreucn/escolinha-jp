import { fileTypeFromBuffer } from 'file-type';
import sharp, { type Sharp } from 'sharp';
import { HttpError } from '../../http/errors.js';
import { isAllowedType, ruleFor, typeNotAllowedMessage, type FileKind } from './files.rules.js';

// The image pipeline. The type comes from the bytes and the image is decoded and encoded again, so
// EXIF, GPS, camera data, XMP, IPTC, embedded thumbnails and colour profiles never survive.
// Nothing of the original upload is kept. Two doors into it:
// - `processPublicImage` (M9-D8): every image that reaches the public bucket, cut to a size;
// - `processPrivateImage` (DEV-357): the private photos other people open, at their full size.

/** What an image is for; a logo is cut smaller than a photo. */
export const SITE_IMAGE_PURPOSES = ['hero', 'about', 'race', 'logo'] as const;
export type SitePurpose = (typeof SITE_IMAGE_PURPOSES)[number];
/**
 * Every purpose of a public image: the panel's upload purposes, plus `post` for the public copy of
 * a post image (M9-D10), which only the API makes.
 */
export type PublicImagePurpose = SitePurpose | 'post';

/** Longest side, in pixels, after the cut (M9-D8). */
const MAX_SIDE: Record<PublicImagePurpose, number> = {
  hero: 2000,
  about: 2000,
  race: 2000,
  logo: 800,
  post: 2000,
};

/** The longest side of the smallest image the site accepts. */
export const MIN_SITE_IMAGE_SIDE = 100;

/**
 * Most pixels the decoder will open (a 5 MB file can hold a far larger image: a decompression
 * bomb). 40 megapixels is a 7000 x 5700 photo, more than any camera upload the site needs.
 */
const MAX_INPUT_PIXELS = 40_000_000;

const QUALITY = 85;

export interface ProcessedImage {
  bytes: Buffer;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  /** Size of the re-encoded image. */
  width: number;
  height: number;
}

/** The refusal of anything the pipeline cannot take, with the list of types of that kind. */
const notAnImage = (kind: FileKind) =>
  new HttpError(400, 'file_type_not_allowed', typeNotAllowedMessage(ruleFor(kind)));

const imageTooSmall = () =>
  new HttpError(
    400,
    'image_too_small',
    `A imagem é pequena demais. Envie uma imagem com pelo menos ${MIN_SITE_IMAGE_SIDE} px no lado maior.`,
  );

// libvips keeps its own cache of decoded images; the API container is small and uploads are rare.
sharp.cache(false);

const PNG_SIGNATURE_LENGTH = 8;

/** True when a PNG has an animation control chunk (`acTL`): an animated PNG (APNG). */
function isAnimatedPng(bytes: Buffer): boolean {
  let offset = PNG_SIGNATURE_LENGTH;
  while (offset + 8 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('latin1', offset + 4, offset + 8);
    if (type === 'acTL') return true;
    // `acTL` always comes before the first image data chunk.
    if (type === 'IDAT' || type === 'IEND') return false;
    offset += 12 + length;
  }
  return false;
}

let lastImage: Promise<void> = Promise.resolve();

/**
 * Runs `work` after every image before it: one 40-megapixel photo can take more than half of the
 * API container's 512 MB, so two decoded together would end the process. Each route's upload slots
 * bound how many wait.
 */
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const result = lastImage.then(work);
  lastImage = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

interface Reencoding {
  /** The kind whose types are allowed and named in a refusal. */
  kind: FileKind;
  /** Longest side after the cut; without it the image keeps its size. */
  maxSide?: number;
  /** The longest side of the smallest image accepted; without it any size is. */
  minSide?: number;
  encode: (pipeline: Sharp, mimeType: ProcessedImage['mimeType']) => Sharp;
}

async function reencode(
  bytes: Buffer,
  { kind, maxSide, minSide, encode }: Reencoding,
): Promise<ProcessedImage> {
  const detected = await fileTypeFromBuffer(bytes);
  if (!isAllowedType(ruleFor(kind), detected?.mime)) throw notAnImage(kind);
  if (detected.mime === 'application/pdf') throw notAnImage(kind);
  const mimeType = detected.mime;
  if (mimeType === 'image/png' && isAnimatedPng(bytes)) throw notAnImage(kind);

  try {
    const input = sharp(bytes, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS });
    const meta = await input.metadata();
    const { width, height } = meta;
    if (width === undefined || height === undefined) throw notAnImage(kind);
    if ((meta.pages ?? 1) > 1) throw notAnImage(kind);
    if (width * height > MAX_INPUT_PIXELS) throw notAnImage(kind);
    if (minSide !== undefined && Math.max(width, height) < minSide) throw imageTooSmall();

    const upright = input.rotate();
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
    // No `withMetadata`: sharp then writes none of the input's metadata. The format stays the one
    // detected from the bytes.
    const out = await encode(pipeline, mimeType).toBuffer({ resolveWithObject: true });
    return { bytes: out.data, mimeType, width: out.info.width, height: out.info.height };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    // A decoder error can quote the input; only the fixed refusal leaves this function.
    throw notAnImage(kind);
  }
}

/**
 * Validates and re-encodes one image for the public bucket.
 *
 * Refuses with 400 `file_type_not_allowed` anything that is not a still JPEG, PNG or WEBP by its
 * bytes (SVG, GIF, HTML, a PDF, an animation, a corrupt file, a decompression bomb), and with 400
 * `image_too_small` an image whose longest side is under 100 px. The client's file name and
 * declared type are never consulted. The EXIF orientation is applied to the pixels first, so a
 * phone photo stays upright after its metadata is gone.
 */
export function processPublicImage(
  bytes: Buffer,
  purpose: PublicImagePurpose,
): Promise<ProcessedImage> {
  return oneAtATime(() =>
    reencode(bytes, {
      kind: 'site_image',
      maxSide: MAX_SIDE[purpose],
      minSide: MIN_SITE_IMAGE_SIDE,
      encode: (pipeline, mimeType) =>
        mimeType === 'image/jpeg'
          ? pipeline.jpeg({ quality: QUALITY })
          : mimeType === 'image/png'
            ? pipeline.png({ compressionLevel: 9 })
            : pipeline.webp({ quality: QUALITY }),
    }),
  );
}

/**
 * Re-encodes a photo that stays private (DEV-357), so it never carries the place where it was
 * taken. It keeps every pixel (a photographed medical certificate must stay readable) and has no
 * smallest size. The result can take more bytes than `bytes`: the size limit of the kind is for
 * what is received. Refuses as `processPublicImage` does, with the list of types of `kind`.
 *
 * The encoders are the ones that fit the API container at full size, 40 megapixels on one CPU:
 * without `optimiseCoding` a JPEG is written as it is decoded instead of being held whole (383 MB
 * become 156 MB for a turned photo), PNG level 6 takes 2 seconds where level 9 takes 34, and WEBP
 * effort 2 takes 2 where the default takes 9.
 */
export function processPrivateImage(bytes: Buffer, kind: FileKind): Promise<ProcessedImage> {
  return oneAtATime(() =>
    reencode(bytes, {
      kind,
      encode: (pipeline, mimeType) =>
        mimeType === 'image/jpeg'
          ? pipeline.jpeg({ quality: QUALITY, optimiseCoding: false })
          : mimeType === 'image/png'
            ? pipeline.png({ compressionLevel: 6, adaptiveFiltering: true })
            : pipeline.webp({ quality: QUALITY, effort: 2 }),
    }),
  );
}
