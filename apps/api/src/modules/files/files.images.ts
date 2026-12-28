import { fileTypeFromBuffer } from 'file-type';
import { HttpError } from '../../http/errors.js';
import type { ImageJob, ImageMimeType } from './files.images.decoder.js';
import { runImageJob } from './files.images.process.js';
import {
  isAllowedType,
  ruleFor,
  tooManyPixelsMessage,
  typeNotAllowedMessage,
  type FileKind,
} from './files.rules.js';

// The image pipeline. The type comes from the bytes and the image is decoded and encoded again, so
// EXIF, GPS, camera data, XMP, IPTC, embedded thumbnails and colour profiles never survive.
// Nothing of the original upload is kept. The decoding runs in a process of its own
// (`files.images.process.ts`). Two doors into it:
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

export interface ProcessedImage {
  bytes: Buffer;
  mimeType: ImageMimeType;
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

/** A queue that runs one piece of work at a time, in order, whatever the ones before it did. */
export function createQueue(): <T>(work: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const result = last.then(work);
    last = result.catch(() => undefined);
    return result;
  };
}

/**
 * One image at a time in the whole API: one photo can take half of the container's 512 MB, so two
 * decoded together would not fit. Each route's upload slots bound how many wait.
 * Never wait here inside a database transaction (DEV-359): the wait can last for many images.
 */
const oneAtATime = createQueue();

/** `kind` is the one whose types are allowed and named in a refusal. */
async function reencode(
  bytes: Buffer,
  kind: FileKind,
  options: Omit<ImageJob, 'mimeType'>,
): Promise<ProcessedImage> {
  const detected = await fileTypeFromBuffer(bytes);
  if (!isAllowedType(ruleFor(kind), detected?.mime)) throw notAnImage(kind);
  if (detected.mime === 'application/pdf') throw notAnImage(kind);
  const mimeType = detected.mime;
  if (mimeType === 'image/png' && isAnimatedPng(bytes)) throw notAnImage(kind);

  const { answer, image } = await runImageJob(bytes, { ...options, mimeType });
  switch (answer.outcome) {
    case 'done':
      return { bytes: image, mimeType, width: answer.width, height: answer.height };
    case 'too_many_pixels':
      throw new HttpError(400, 'file_too_large', tooManyPixelsMessage(answer.pixels, answer.limit));
    case 'too_small':
      throw imageTooSmall();
    case 'not_an_image':
      throw notAnImage(kind);
  }
}

/**
 * Validates and re-encodes one image for the public bucket.
 *
 * Refuses with 400 `file_type_not_allowed` anything that is not a still JPEG, PNG or WEBP by its
 * bytes (SVG, GIF, HTML, a PDF, an animation, a corrupt file), with 400 `file_too_large` one with
 * too many pixels (`PIXEL_LIMITS` of the decoder), and with 400 `image_too_small` one whose longest
 * side is under 100 px. The client's file name and declared type are never consulted. The EXIF
 * orientation is applied to the pixels first, so a phone photo stays upright after its metadata is
 * gone.
 */
export function processPublicImage(
  bytes: Buffer,
  purpose: PublicImagePurpose,
): Promise<ProcessedImage> {
  return oneAtATime(() =>
    reencode(bytes, 'site_image', {
      encoding: 'small',
      maxSide: MAX_SIDE[purpose],
      minSide: MIN_SITE_IMAGE_SIDE,
    }),
  );
}

/**
 * Re-encodes a photo that stays private (DEV-357), so it never carries the place where it was
 * taken. It keeps every pixel (a photographed medical certificate must stay readable) and has no
 * smallest size. The result can take more bytes than `bytes`: the size limit of the kind is for
 * what is received. Refuses as `processPublicImage` does, with the list of types of `kind`.
 */
export function processPrivateImage(bytes: Buffer, kind: FileKind): Promise<ProcessedImage> {
  return oneAtATime(() => reencode(bytes, kind, { encoding: 'fast' }));
}
