import sharp from 'sharp';

/** Text planted in the metadata of `jpegWithGps`, so a test can search the stored bytes for it. */
export const EXIF_MARKER = 'LeakyCamera';

/** A real JPEG carrying GPS, camera and description EXIF, built in code (no binary fixture). */
export function jpegWithGps(width = 1200, height = 800): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: '#336699' } })
    .jpeg()
    .withExif({
      IFD0: { Make: EXIF_MARKER, ImageDescription: 'Casa da familia Silva' },
      IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '17/1 47/1 0/1' },
    })
    .toBuffer();
}

export function pngImage(width = 400, height = 300): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 4, background: '#cc3300' } })
    .png()
    .toBuffer();
}

export function webpImage(width = 400, height = 300): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: '#33aa66' } })
    .webp()
    .toBuffer();
}

export function animatedWebp(): Promise<Buffer> {
  const frame = (background: string) =>
    sharp({ create: { width: 200, height: 200, channels: 3, background } })
      .png()
      .toBuffer();
  return Promise.all([frame('red'), frame('blue')]).then((frames) =>
    sharp(frames, { join: { animated: true } })
      .webp({ delay: [100, 100], loop: 0 })
      .toBuffer(),
  );
}

export const SVG_BYTES = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><script>alert(1)</script></svg>',
);
