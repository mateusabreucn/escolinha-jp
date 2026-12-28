import { crc32 } from 'node:zlib';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  animatedPng,
  animatedWebp,
  corruptJpeg,
  leakyPhoto,
  leaksIn,
  pictureOf,
  plainImage,
} from '../../../test/helpers/images.js';
import { HttpError } from '../../http/errors.js';
import { processPrivateImage, processPublicImage } from './files.images.js';

// The public image pipeline (M9-D8): type from the bytes, size cap by purpose, one re-encode that
// drops every piece of metadata. Images are built in code so no binary fixture lives in the repo.

const GPS = { GPSLatitudeRef: 'S', GPSLatitude: '17/1 47/1 0/1' };

async function jpegWithExif(width = 3000, height = 2000, orientation = 1): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: '#336699' } })
    .jpeg()
    .withExif({
      IFD0: { Make: 'LeakyCamera', ImageDescription: 'Segredo de familia' },
      IFD3: GPS,
    })
    .withMetadata({ orientation })
    .toBuffer();
}

const solid = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 4, background: '#336699' } });

async function refusal(promise: Promise<unknown>): Promise<HttpError> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(HttpError);
  return error as HttpError;
}

describe('processPublicImage', () => {
  it('drops EXIF, GPS and camera data from a JPEG and re-encodes it', async () => {
    const input = await jpegWithExif();
    expect(input.includes('LeakyCamera')).toBe(true);
    expect((await sharp(input).metadata()).exif).toBeDefined();

    const out = await processPublicImage(input, 'hero');

    expect(out.mimeType).toBe('image/jpeg');
    expect(out.bytes.equals(input)).toBe(false);
    expect(out.bytes.includes('LeakyCamera')).toBe(false);
    expect(out.bytes.includes('Segredo')).toBe(false);
    expect(out.bytes.includes('Exif')).toBe(false);
    const meta = await sharp(out.bytes).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(meta.iptc).toBeUndefined();
  });

  it('converts a non-sRGB ICC profile (Display P3) to sRGB before dropping the profile', async () => {
    const p3 = await sharp({
      create: { width: 200, height: 200, channels: 3, background: { r: 220, g: 40, b: 60 } },
    })
      .withIccProfile('p3')
      .png()
      .toBuffer();
    const inputMeta = await sharp(p3).metadata();
    expect(inputMeta.icc).toBeDefined();
    const inputChannels = (await sharp(p3).stats()).channels.map((c) => Math.round(c.mean));
    // Display P3 encodes the same red with a lower R channel and higher G/B than sRGB.
    expect(inputChannels[0]).toBeLessThan(210);

    const out = await processPublicImage(p3, 'hero');
    const outMeta = await sharp(out.bytes).metadata();
    expect(outMeta.icc).toBeUndefined();
    expect(outMeta.space).toBe('srgb');

    const outChannels = (await sharp(out.bytes).stats()).channels.map((c) => Math.round(c.mean));
    expect(outChannels[0]).toBeGreaterThanOrEqual(218);
    expect(outChannels[0]).toBeLessThanOrEqual(222);
    expect(outChannels[1]).toBeGreaterThanOrEqual(38);
    expect(outChannels[1]).toBeLessThanOrEqual(42);
    expect(outChannels[2]).toBeGreaterThanOrEqual(58);
    expect(outChannels[2]).toBeLessThanOrEqual(62);
  });

  it('applies the EXIF orientation to the pixels before dropping it', async () => {
    // Orientation 6 = rotated 90 degrees: a 600x400 file is shown as 400x600.
    const out = await processPublicImage(await jpegWithExif(600, 400, 6), 'about');
    expect(out).toMatchObject({ width: 400, height: 600 });
  });

  it('cuts the longest side to 2000 px, keeping the aspect ratio', async () => {
    const out = await processPublicImage(await jpegWithExif(3000, 1500), 'race');
    expect(out).toMatchObject({ width: 2000, height: 1000 });
    const portrait = await processPublicImage(await jpegWithExif(1500, 3000), 'hero');
    expect(portrait).toMatchObject({ width: 1000, height: 2000 });
  });

  it('cuts a logo to 800 px', async () => {
    const out = await processPublicImage(await solid(1600, 400).png().toBuffer(), 'logo');
    expect(out).toMatchObject({ mimeType: 'image/png', width: 800, height: 200 });
  });

  it('never enlarges a small image', async () => {
    const out = await processPublicImage(await solid(300, 200).png().toBuffer(), 'hero');
    expect(out).toMatchObject({ width: 300, height: 200 });
  });

  it('keeps the transparency of a PNG', async () => {
    const input = await sharp({
      create: {
        width: 300,
        height: 300,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0.2 },
      },
    })
      .png()
      .toBuffer();
    const out = await processPublicImage(input, 'logo');
    expect(out.mimeType).toBe('image/png');
    expect((await sharp(out.bytes).metadata()).hasAlpha).toBe(true);
  });

  it('keeps the detected type: WEBP stays WEBP', async () => {
    const out = await processPublicImage(await solid(400, 300).webp().toBuffer(), 'about');
    expect(out.mimeType).toBe('image/webp');
    expect((await sharp(out.bytes).metadata()).format).toBe('webp');
  });

  it('refuses an SVG, even one named .png', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><script>alert(1)</script></svg>',
    );
    const error = await refusal(processPublicImage(svg, 'hero'));
    expect(error).toMatchObject({ statusCode: 400, code: 'file_type_not_allowed' });
  });

  it('refuses bytes that are not an image, whatever the client declared', async () => {
    const html = Buffer.from('<!doctype html><script>alert(1)</script>');
    expect(await refusal(processPublicImage(html, 'hero'))).toMatchObject({
      code: 'file_type_not_allowed',
    });
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\n%%EOF\n');
    expect(await refusal(processPublicImage(pdf, 'hero'))).toMatchObject({
      code: 'file_type_not_allowed',
    });
    expect(await refusal(processPublicImage(Buffer.alloc(0), 'hero'))).toMatchObject({
      code: 'file_type_not_allowed',
    });
  });

  it('refuses a GIF', async () => {
    const gif = await solid(300, 300).gif().toBuffer();
    expect(await refusal(processPublicImage(gif, 'hero'))).toMatchObject({
      code: 'file_type_not_allowed',
    });
  });

  it('refuses an animated WEBP', async () => {
    const frame = (background: string) =>
      sharp({ create: { width: 200, height: 200, channels: 3, background } })
        .png()
        .toBuffer();
    const animated = await sharp([await frame('red'), await frame('blue')], {
      join: { animated: true },
    })
      .webp({ delay: [100, 100], loop: 0 })
      .toBuffer();
    expect((await sharp(animated).metadata()).pages).toBe(2);
    expect(await refusal(processPublicImage(animated, 'hero'))).toMatchObject({
      code: 'file_type_not_allowed',
    });
  });

  it('refuses an animated PNG (APNG)', async () => {
    const png = await solid(200, 200).png().toBuffer();
    const type = Buffer.from('acTL');
    const data = Buffer.from([0, 0, 0, 2, 0, 0, 0, 0]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([type, data])));
    const chunk = Buffer.concat([length, type, data, crc]);
    const ihdrEnd = 8 + 4 + 4 + 13 + 4;
    const apng = Buffer.concat([png.subarray(0, ihdrEnd), chunk, png.subarray(ihdrEnd)]);
    expect(await refusal(processPublicImage(apng, 'hero'))).toMatchObject({
      code: 'file_type_not_allowed',
    });
  });

  it('refuses a corrupt image whose header looks valid', async () => {
    const good = await jpegWithExif(800, 600);
    const corrupt = Buffer.concat([good.subarray(0, 400), Buffer.alloc(2000, 0x41)]);
    expect(await refusal(processPublicImage(corrupt, 'hero'))).toMatchObject({
      statusCode: 400,
      code: 'file_type_not_allowed',
    });
    const truncated = good.subarray(0, 120);
    expect(await refusal(processPublicImage(truncated, 'hero'))).toMatchObject({
      code: 'file_type_not_allowed',
    });
  });

  it('refuses an image that is too small (image_too_small)', async () => {
    const tiny = await solid(40, 40).png().toBuffer();
    expect(await refusal(processPublicImage(tiny, 'hero'))).toMatchObject({
      statusCode: 400,
      code: 'image_too_small',
    });
    const onePixel = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=',
      'base64',
    );
    expect(await refusal(processPublicImage(onePixel, 'logo'))).toMatchObject({
      code: 'image_too_small',
    });
  });

  it('refuses an image with too many pixels (decompression bomb)', async () => {
    const huge = await solid(9000, 9000).png({ compressionLevel: 1 }).toBuffer();
    expect(huge.length).toBeLessThan(5 * 1024 * 1024);
    expect(await refusal(processPublicImage(huge, 'hero'))).toMatchObject({
      code: 'file_too_large',
    });
  }, 15_000);
});

describe('processPrivateImage (DEV-357)', () => {
  it.each(['jpeg', 'png', 'webp'] as const)(
    'leaves only the picture in a %s, upright and at its full size',
    async (format) => {
      const photo = await leakyPhoto(format, { width: 2600, height: 1300 });
      const out = await processPrivateImage(photo.bytes, 'post_image');
      expect(out).toMatchObject({ mimeType: photo.mimeType, width: 1300, height: 2600 });
      expect(leaksIn(out.bytes, photo.planted)).toEqual([]);
      expect(await pictureOf(out.bytes)).toMatchObject({ top: 'red', bottom: 'blue' });
    },
  );

  it.each([
    [3, { width: 120, height: 80, left: 'blue', right: 'red' }],
    [8, { width: 80, height: 120, top: 'blue', bottom: 'red' }],
  ])('turns the pixels for orientation %i', async (orientation, expected) => {
    const photo = await leakyPhoto('jpeg', { orientation });
    const out = await processPrivateImage(photo.bytes, 'athlete_photo');
    expect(await pictureOf(out.bytes)).toMatchObject(expected);
  });

  it('drops a second picture kept after the first, as phones do (MPO, motion photo)', async () => {
    const photo = await leakyPhoto('jpeg');
    const out = await processPrivateImage(
      Buffer.concat([photo.bytes, photo.bytes]),
      'athlete_photo',
    );
    expect(leaksIn(out.bytes, photo.planted)).toEqual([]);
  });

  it('accepts a single pixel: the smallest side belongs to the public site', async () => {
    const pixel = await solid(1, 1).png().toBuffer();
    expect(await processPrivateImage(pixel, 'athlete_photo')).toMatchObject({
      width: 1,
      height: 1,
    });
  });

  it.each([
    ['athlete_photo', 'Tipo de arquivo não permitido. Envie um arquivo JPEG, PNG ou WEBP.'],
    [
      'attendance_justification',
      'Tipo de arquivo não permitido. Envie um arquivo PDF, JPEG ou PNG.',
    ],
  ] as const)('refuses for %s with its own list of types', async (kind, message) => {
    for (const build of [corruptJpeg, animatedWebp, animatedPng]) {
      expect(await refusal(processPrivateImage(await build(), kind))).toMatchObject({
        statusCode: 400,
        code: 'file_type_not_allowed',
        message,
      });
    }
  });
});

const MB = 1024 * 1024;

/** 12, 24 and 50 megapixels, as phones write them. */
const PHONE_12 = [4080, 3060] as const;
const PHONE_24 = [5712, 4284] as const;
const PHONE_50 = [8160, 6120] as const;

describe('the pixel limits (DEV-359)', () => {
  it.each([
    ['jpeg', PHONE_12],
    ['jpeg progressive', PHONE_12],
    ['webp', PHONE_12],
    ['jpeg', PHONE_24],
    ['jpeg progressive', PHONE_24],
    ['webp', PHONE_24],
  ] as const)('accept a phone photo written as %s of %j', async (writing, [width, height]) => {
    const out = await processPrivateImage(await plainImage(writing, width, height), 'post_image');
    expect(out).toMatchObject({ width, height });
  });

  it.each([
    // [how the file is written, the limit in megapixels, as the message says it]
    ['jpeg', 40, '40'],
    ['jpeg cmyk', 40, '40'],
    ['png', 40, '40'],
    ['jpeg progressive', 25, '25'],
    ['jpeg multi-scan', 25, '25'],
    ['png 16-bit', 25, '25'],
    ['png interlaced', 25, '25'],
    ['webp', 25, '25'],
    ['jpeg cmyk progressive', 12.5, '12,5'],
    ['png 16-bit interlaced', 12.5, '12,5'],
    ['webp transparent', 12.5, '12,5'],
    ['webp lossless', 12.5, '12,5'],
  ] as const)(
    '%s: takes %d megapixels and refuses more',
    async (writing, megapixels, label) => {
      const width = 2500;
      const most = (megapixels * 1_000_000) / width;
      expect(
        await processPrivateImage(await plainImage(writing, width, most), 'athlete_photo'),
      ).toMatchObject({ width, height: most });

      const over = await plainImage(writing, width, most + 1);
      expect(over.length).toBeLessThan(5 * MB);
      const error = await refusal(processPrivateImage(over, 'athlete_photo'));
      expect(error).toMatchObject({ statusCode: 400, code: 'file_too_large' });
      expect(error.message).toContain(`o limite para este tipo de arquivo é ${label}.`);
    },
    // The CMYK ones take 15 seconds on a free machine, most of it to build the picture.
    120_000,
  );

  it('says how many pixels the photo has, the limit and what to do', async () => {
    const photo = await plainImage('jpeg', ...PHONE_50);
    expect((await refusal(processPrivateImage(photo, 'post_image'))).message).toBe(
      'A foto tem pixels demais: são 50 megapixels e o limite para este tipo de arquivo é 40. ' +
        'Diminua a resolução na câmera do celular ou envie uma cópia menor da foto.',
    );
  });

  it('never says a refused photo has as many pixels as the limit', async () => {
    const photo = await plainImage('jpeg', 8000, 5001);
    expect((await refusal(processPrivateImage(photo, 'post_image'))).message).toContain(
      'são 40,1 megapixels e o limite para este tipo de arquivo é 40.',
    );
  });

  it('are the same for an image of the public site', async () => {
    for (const writing of ['jpeg progressive', 'webp'] as const) {
      expect(
        await refusal(processPublicImage(await plainImage(writing, 5000, 5001), 'hero')),
      ).toMatchObject({ statusCode: 400, code: 'file_too_large' });
    }
  });

  it('refuse a picture that claims far more pixels than it holds, without decoding it', async () => {
    const small = await plainImage('png', 100, 100);
    small.writeUInt32BE(60_000, 16);
    small.writeUInt32BE(60_000, 20);
    small.writeUInt32BE(crc32(small.subarray(12, 29)), 29);
    expect(await refusal(processPrivateImage(small, 'post_image'))).toMatchObject({
      code: 'file_too_large',
    });
  });
});
