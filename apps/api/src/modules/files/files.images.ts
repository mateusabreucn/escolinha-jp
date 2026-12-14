import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import { HttpError } from '../../http/errors.js';
import { isAllowedType, ruleFor, typeNotAllowedMessage } from './files.rules.js';

// The public image pipeline (M9-D8). Every image that reaches the public bucket goes through
// `processPublicImage`: the type comes from the bytes, the image is decoded and encoded again
// (so EXIF, GPS, camera data, XMP, IPTC, embedded thumbnails and colour profiles never survive),
// and the longest side is cut. Nothing of the original upload is kept.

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

const notAnImage = () =>
  new HttpError(400, 'file_type_not_allowed', typeNotAllowedMessage(ruleFor('site_image')));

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

/**
 * Validates and re-encodes one image for the public bucket.
 *
 * Refuses with 400 `file_type_not_allowed` anything that is not a still JPEG, PNG or WEBP by its
 * bytes (SVG, GIF, HTML, a PDF, an animation, a corrupt file, a decompression bomb), and with 400
 * `image_too_small` an image whose longest side is under 100 px. The client's file name and
 * declared type are never consulted. The EXIF orientation is applied to the pixels first, so a
 * phone photo stays upright after its metadata is gone.
 */
export async function processPublicImage(
  bytes: Buffer,
  purpose: PublicImagePurpose,
): Promise<ProcessedImage> {
  const detected = await fileTypeFromBuffer(bytes);
  if (!isAllowedType(ruleFor('site_image'), detected?.mime)) throw notAnImage();
  const mimeType = detected.mime as ProcessedImage['mimeType'];
  if (mimeType === 'image/png' && isAnimatedPng(bytes)) throw notAnImage();

  try {
    const input = sharp(bytes, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS });
    const meta = await input.metadata();
    const { width, height } = meta;
    if (width === undefined || height === undefined) throw notAnImage();
    if ((meta.pages ?? 1) > 1) throw notAnImage();
    if (width * height > MAX_INPUT_PIXELS) throw notAnImage();
    if (Math.max(width, height) < MIN_SITE_IMAGE_SIDE) throw imageTooSmall();

    const side = MAX_SIDE[purpose];
    const pipeline = input
      .rotate()
      .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
      // Convert wide-gamut / non-sRGB profiles to sRGB before dropping the ICC profile.
      .toColourspace('srgb');
    // No `withMetadata`: sharp then writes none of the input's metadata. The format stays the one
    // detected from the bytes.
    const encoded =
      mimeType === 'image/jpeg'
        ? pipeline.jpeg({ quality: QUALITY })
        : mimeType === 'image/png'
          ? pipeline.png({ compressionLevel: 9 })
          : pipeline.webp({ quality: QUALITY });
    const out = await encoded.toBuffer({ resolveWithObject: true });
    return { bytes: out.data, mimeType, width: out.info.width, height: out.info.height };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    // A decoder error can quote the input; only the fixed refusal leaves this function.
    throw notAnImage();
  }
}
