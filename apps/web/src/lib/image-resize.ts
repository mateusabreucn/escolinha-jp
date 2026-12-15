/** The longest side of a stored photo, in pixels. A phone camera makes 4000 px or more. */
export const MAX_IMAGE_SIDE = 1024;
const QUALITY = 0.85;
/** Tried in order: the browser answers another type when it cannot encode the one asked for. */
const OUTPUT_TYPES = ['image/webp', 'image/jpeg'] as const;
const EXTENSIONS: Record<string, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg' };

export interface Size {
  width: number;
  height: number;
}

/** A decoded picture, already turned upright by its EXIF orientation. */
export interface DecodedImage extends Size {
  close: () => void;
}

/** The browser functions the resize needs; a test passes a fake, the page uses the real ones. */
export interface ImageEnv {
  decode: (file: Blob) => Promise<DecodedImage>;
  /** The encoded picture, or `null`; its `type` may differ from `type` when unsupported. */
  encode: (image: DecodedImage, size: Size, type: string, quality: number) => Promise<Blob | null>;
}

/** The browser cannot read the file as an image (not an image, corrupt, or a format it lacks). */
export class ImageUnreadableError extends Error {
  constructor() {
    super('The browser cannot read this image.');
    this.name = 'ImageUnreadableError';
  }
}

/** Scales down so the longest side is at most `maxSide`; a smaller picture is never enlarged. */
export function fitWithin(width: number, height: number, maxSide = MAX_IMAGE_SIDE): Size {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

const browserEnv: ImageEnv = {
  // `from-image` turns a phone photo upright using its EXIF orientation, which the encoded copy
  // then no longer carries.
  decode: (file) => createImageBitmap(file, { imageOrientation: 'from-image' }),
  encode: (image, size, type, quality) => {
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) return Promise.resolve(null);
    // JPEG has no transparency: a transparent PNG would turn black without this.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(image, 0, 0, size.width, size.height);
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  },
};

/** `IMG_01.jpeg` becomes `IMG_01.webp`: the name follows the new type. */
function renamed(name: string, type: string): string {
  const dot = name.lastIndexOf('.');
  return `${dot > 0 ? name.slice(0, dot) : name}.${EXTENSIONS[type]}`;
}

/**
 * Scales a picture to at most 1024 px on its longest side and encodes it as WEBP, or as JPEG when
 * the browser cannot make WEBP. Always re-encodes, so the orientation is applied even to a small
 * photo. Throws `ImageUnreadableError` when the browser cannot read or encode it.
 */
export async function resizeImage(file: File, env: ImageEnv = browserEnv): Promise<File> {
  let image: DecodedImage;
  try {
    image = await env.decode(file);
  } catch {
    throw new ImageUnreadableError();
  }
  try {
    if (image.width < 1 || image.height < 1) throw new ImageUnreadableError();
    const size = fitWithin(image.width, image.height);
    for (const type of OUTPUT_TYPES) {
      const blob = await env.encode(image, size, type, QUALITY);
      if (blob?.type === type) return new File([blob], renamed(file.name, type), { type });
    }
    throw new ImageUnreadableError();
  } finally {
    image.close();
  }
}
