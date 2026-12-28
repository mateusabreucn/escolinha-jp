import { randomBytes } from 'node:crypto';
import { crc32 } from 'node:zlib';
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

// Photos carrying every kind of metadata a phone or an editor writes, for the private uploads
// (DEV-357). The container parts are written by hand because sharp cannot write a GPS block with a
// thumbnail, an IPTC record or a PNG text chunk.

export type PhotoFormat = 'jpeg' | 'png' | 'webp';

export const PHOTO_MIME = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
} as const satisfies Record<PhotoFormat, string>;

const XMP_MARKER = 'LeakyXmpPlace';
const IPTC_MARKER = 'LeakyIptcCity';
const TEXT_MARKER = 'LeakyTextComment';

/** Latitude 17° 47' 52.831" as the three rationals of the EXIF GPS block (big endian). */
const GPS_LATITUDE = uint32s(17, 1, 47, 1, 52_831, 1000);

function uint32s(...values: number[]): Buffer {
  const bytes = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => bytes.writeUInt32BE(value, index * 4));
  return bytes;
}

interface TiffEntry {
  tag: number;
  /** 2 = ASCII, 3 = SHORT, 4 = LONG, 5 = RATIONAL. */
  type: 2 | 3 | 4 | 5;
  count: number;
  /** Four bytes: the value itself, or the offset of a longer one. */
  value: Buffer;
}

const short = (value: number) => Buffer.from([value >> 8, value & 0xff, 0, 0]);

function tiffDirectory(entries: TiffEntry[], next: number): Buffer {
  const head = Buffer.alloc(2);
  head.writeUInt16BE(entries.length);
  return Buffer.concat([
    head,
    ...entries.map(({ tag, type, count, value }) => {
      const entry = Buffer.alloc(12);
      entry.writeUInt16BE(tag, 0);
      entry.writeUInt16BE(type, 2);
      entry.writeUInt32BE(count, 4);
      value.copy(entry, 8);
      return entry;
    }),
    uint32s(next),
  ]);
}

/** A TIFF block with the camera, the orientation, a GPS position and an embedded thumbnail. */
function exifBlock(orientation: number, thumbnail: Buffer): Buffer {
  const make = Buffer.from(`${EXIF_MARKER}\0`);
  const size = (entries: number) => 2 + entries * 12 + 4;
  const makeAt = 8 + size(3);
  const gpsAt = makeAt + make.length;
  const latitudeAt = gpsAt + size(2);
  const thumbnailIfdAt = latitudeAt + GPS_LATITUDE.length;
  const thumbnailAt = thumbnailIfdAt + size(3);
  return Buffer.concat([
    Buffer.from('MM\0*'),
    uint32s(8),
    tiffDirectory(
      [
        { tag: 0x010f, type: 2, count: make.length, value: uint32s(makeAt) },
        { tag: 0x0112, type: 3, count: 1, value: short(orientation) },
        { tag: 0x8825, type: 4, count: 1, value: uint32s(gpsAt) },
      ],
      thumbnailIfdAt,
    ),
    make,
    tiffDirectory(
      [
        { tag: 1, type: 2, count: 2, value: Buffer.from('S\0\0\0') },
        { tag: 2, type: 5, count: 3, value: uint32s(latitudeAt) },
      ],
      0,
    ),
    GPS_LATITUDE,
    tiffDirectory(
      [
        { tag: 0x0103, type: 3, count: 1, value: short(6) },
        { tag: 0x0201, type: 4, count: 1, value: uint32s(thumbnailAt) },
        { tag: 0x0202, type: 4, count: 1, value: uint32s(thumbnail.length) },
      ],
      0,
    ),
    thumbnail,
  ]);
}

const XMP_PACKET =
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
  `<rdf:Description xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" photoshop:City="${XMP_MARKER}"/>` +
  '</rdf:RDF></x:xmpmeta>';

function jpegSegment(marker: number, data: Buffer): Buffer {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(data.length + 2, 2);
  return Buffer.concat([head, data]);
}

/** The IPTC record (city, dataset 2:90) inside the Photoshop block JPEG files carry it in. */
function iptcBlock(): Buffer {
  const city = Buffer.from(IPTC_MARKER);
  const record = Buffer.concat([Buffer.from([0x1c, 2, 90, 0, city.length]), city]);
  return Buffer.concat([
    Buffer.from('Photoshop 3.0\x008BIM'),
    Buffer.from([0x04, 0x04, 0, 0]),
    uint32s(record.length),
    record,
    Buffer.alloc(record.length % 2),
  ]);
}

function pngChunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([uint32s(data.length), body, uint32s(crc32(body))]);
}

function webpChunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.write(type, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
}

const PNG_IHDR_END = 8 + 4 + 4 + 13 + 4;

export interface LeakyPhoto {
  bytes: Buffer;
  mimeType: (typeof PHOTO_MIME)[PhotoFormat];
  /** Every byte sequence planted in the file: none may be in the stored object. */
  planted: Record<string, Buffer>;
}

/**
 * A photo as a phone held upright writes it: the pixels lie on their side (`width` x `height`, red
 * on the left and blue on the right) and EXIF orientation 6 says to turn them, so it is shown as
 * `height` x `width` with red on top. Carries EXIF, GPS, a thumbnail and XMP in every format, IPTC
 * in JPEG and PNG, and a text comment in JPEG and PNG.
 */
export async function leakyPhoto(
  format: PhotoFormat,
  { width = 120, height = 80, orientation = 6 } = {},
): Promise<LeakyPhoto> {
  const blue = await sharp({
    create: { width: Math.ceil(width / 2), height, channels: 3, background: BLUE },
  })
    .png()
    .toBuffer();
  const plain = await sharp({ create: { width, height, channels: 3, background: RED } })
    .composite([{ input: blue, left: Math.floor(width / 2), top: 0 }])
    [format]()
    .toBuffer();
  const thumbnail = await sharp(plain).resize(16).jpeg({ quality: 40 }).toBuffer();
  const exif = exifBlock(orientation, thumbnail);
  const planted: Record<string, Buffer> = {
    camera: Buffer.from(EXIF_MARKER),
    gps: GPS_LATITUDE,
    thumbnail,
    xmp: Buffer.from(XMP_MARKER),
    ...(format === 'webp'
      ? {}
      : { iptc: Buffer.from(IPTC_MARKER), comment: Buffer.from(TEXT_MARKER) }),
  };
  return { bytes: withMetadata(format, plain, exif), mimeType: PHOTO_MIME[format], planted };
}

function withMetadata(format: PhotoFormat, plain: Buffer, exif: Buffer): Buffer {
  switch (format) {
    case 'jpeg':
      return Buffer.concat([
        plain.subarray(0, 2),
        jpegSegment(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), exif])),
        jpegSegment(0xe1, Buffer.from(`http://ns.adobe.com/xap/1.0/\0${XMP_PACKET}`)),
        jpegSegment(0xed, iptcBlock()),
        jpegSegment(0xfe, Buffer.from(TEXT_MARKER)),
        plain.subarray(2),
      ]);
    case 'png':
      return Buffer.concat([
        plain.subarray(0, PNG_IHDR_END),
        pngChunk('eXIf', exif),
        pngChunk('iTXt', Buffer.from(`XML:com.adobe.xmp\0\0\0\0\0${XMP_PACKET}`)),
        pngChunk('tEXt', Buffer.from(`City\0${IPTC_MARKER}`)),
        pngChunk('tEXt', Buffer.from(`Comment\0${TEXT_MARKER}`)),
        plain.subarray(PNG_IHDR_END),
      ]);
    case 'webp': {
      // The simple file (RIFF + one VP8 chunk) becomes an extended one (VP8X) with metadata.
      const width = plain.readUInt16LE(26) & 0x3fff;
      const height = plain.readUInt16LE(28) & 0x3fff;
      const extended = Buffer.alloc(10);
      extended[0] = 0x08 | 0x04; // EXIF and XMP present
      extended.writeUIntLE(width - 1, 4, 3);
      extended.writeUIntLE(height - 1, 7, 3);
      const body = Buffer.concat([
        Buffer.from('WEBP'),
        webpChunk('VP8X', extended),
        plain.subarray(12),
        webpChunk('EXIF', exif),
        webpChunk('XMP ', Buffer.from(XMP_PACKET)),
      ]);
      const head = Buffer.from('RIFF\0\0\0\0');
      head.writeUInt32LE(body.length, 4);
      return Buffer.concat([head, body]);
    }
  }
}

const RED = { r: 220, g: 20, b: 20 };
const BLUE = { r: 20, g: 20, b: 220 };

/** The parts of an image file that may stay: what draws the picture, and nothing else. */
const DRAWING_PARTS: Record<PhotoFormat, RegExp> = {
  // APP0 (JFIF), tables, frame header and scan. No APP1 (EXIF, XMP), APP2 (ICC, second picture),
  // APP13 (IPTC) nor comment.
  jpeg: /^(e0|db|c0|c2|c4|dd|da)$/,
  png: /^(IHDR|PLTE|tRNS|pHYs|IDAT|IEND)$/,
  webp: /^(VP8X|VP8 |VP8L|ALPH)$/,
};

function partsOf(bytes: Buffer): { format: PhotoFormat; parts: string[]; end: number } {
  const parts: string[] = [];
  if (bytes.readUInt16BE(0) === 0xffd8) {
    let offset = 2;
    for (;;) {
      if (offset + 4 > bytes.length && bytes[offset + 1] !== 0xd9) {
        return { format: 'jpeg', parts: [...parts, 'no end marker'], end: bytes.length };
      }
      const marker = bytes.toString('hex', offset + 1, offset + 2);
      if (marker === 'd9') return { format: 'jpeg', parts, end: offset + 2 };
      parts.push(marker);
      offset += 2 + bytes.readUInt16BE(offset + 2);
      if (marker !== 'da') continue;
      // Entropy-coded data: up to the next marker that is neither a stuffed byte nor a restart.
      while (
        offset < bytes.length &&
        (bytes[offset] !== 0xff || [0, ...RESTARTS].includes(bytes[offset + 1]!))
      ) {
        offset += 1;
      }
    }
  }
  if (bytes.toString('latin1', 1, 4) === 'PNG') {
    let offset = 8;
    while (parts.at(-1) !== 'IEND') {
      parts.push(bytes.toString('latin1', offset + 4, offset + 8));
      offset += 12 + bytes.readUInt32BE(offset);
    }
    return { format: 'png', parts, end: offset };
  }
  let offset = 12;
  while (offset < bytes.length) {
    parts.push(bytes.toString('latin1', offset, offset + 4));
    const length = bytes.readUInt32LE(offset + 4);
    offset += 8 + length + (length % 2);
  }
  return { format: 'webp', parts, end: offset };
}

const RESTARTS = [0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7];

/**
 * What the bytes of an image hold besides the picture: planted sequences still there, parts of the
 * file that carry data about the photo, and bytes after its end. Empty for a clean file.
 */
export function leaksIn(bytes: Buffer, planted: Record<string, Buffer>): string[] {
  const { format, parts, end } = partsOf(bytes);
  return [
    ...Object.entries(planted)
      .filter(([, sequence]) => bytes.includes(sequence))
      .map(([name]) => `planted ${name}`),
    ...parts.filter((part) => !DRAWING_PARTS[format].test(part)).map((part) => `part ${part}`),
    ...(end < bytes.length ? [`${bytes.length - end} bytes after the end`] : []),
  ];
}

/** 'red', 'blue' or the raw channels, of the pixel at a fraction of the width and height. */
async function colourAt(bytes: Buffer, x: number, y: number): Promise<string> {
  const { data, info } = await sharp(bytes)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * 3;
  const [r = 0, g = 0, b = 0] = data.subarray(at, at + 3);
  if (r > 180 && g < 70 && b < 70) return 'red';
  if (b > 180 && g < 70 && r < 70) return 'blue';
  return `${r},${g},${b}`;
}

/** The size and the colours of the pixels as stored, ignoring any orientation tag. */
export async function pictureOf(bytes: Buffer) {
  const { width, height, orientation } = await sharp(bytes).metadata();
  return {
    width,
    height,
    orientation,
    top: await colourAt(bytes, 0.5, 0.1),
    bottom: await colourAt(bytes, 0.5, 0.9),
    left: await colourAt(bytes, 0.1, 0.5),
    right: await colourAt(bytes, 0.9, 0.5),
  };
}

/**
 * True when both files are the same picture: format, size and, within what a new JPEG encoding
 * changes, every channel of every pixel. For a photo the API stored re-encoded.
 */
export async function samePicture(a: Buffer, b: Buffer): Promise<boolean> {
  const [first, second] = await Promise.all(
    [a, b].map(async (bytes) => {
      const { format, width, height } = await sharp(bytes).metadata();
      const pixels = await sharp(bytes).ensureAlpha().raw().toBuffer();
      return { shape: `${format} ${width}x${height}`, pixels };
    }),
  );
  return (
    first!.shape === second!.shape &&
    first!.pixels.every((value, index) => Math.abs(value - second!.pixels[index]!) <= 8)
  );
}

/** A valid still PNG turned into an animated one (APNG) by its animation control chunk. */
export async function animatedPng(): Promise<Buffer> {
  const png = await pngImage();
  return Buffer.concat([
    png.subarray(0, PNG_IHDR_END),
    pngChunk('acTL', uint32s(2, 0)),
    png.subarray(PNG_IHDR_END),
  ]);
}

/** A small file that decodes to 40.6 megapixels, just over the decoder's limit. */
export function decompressionBomb(): Promise<Buffer> {
  return sharp({ create: { width: 7000, height: 5800, channels: 3, background: '#336699' } })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** A JPEG whose header is valid and whose picture is cut and overwritten. */
export async function corruptJpeg(): Promise<Buffer> {
  const good = await jpegWithGps(800, 600);
  return Buffer.concat([good.subarray(0, 700), Buffer.alloc(2000, 0x41)]);
}

/** Noise saved as a JPEG of low quality: encoding it again at a higher one takes more bytes. */
export function noisyJpeg(width: number, height: number, quality: number): Promise<Buffer> {
  return sharp(randomBytes(width * height * 3), { raw: { width, height, channels: 3 } })
    .jpeg({ quality })
    .toBuffer();
}

// Images over a pixel limit (DEV-359): how much memory a picture takes to decode depends on how the
// file is written, so each way of writing has its own limit.

/** Every way of writing an image that the limits tell apart. */
export type ImageWriting =
  | 'jpeg'
  | 'jpeg progressive'
  | 'jpeg multi-scan'
  | 'jpeg cmyk'
  | 'jpeg cmyk progressive'
  | 'png'
  | 'png 16-bit'
  | 'png interlaced'
  | 'png 16-bit interlaced'
  | 'webp'
  | 'webp transparent'
  | 'webp lossless';

/** A plain picture of `width` x `height`, so even a very large one is a small file. */
export async function plainImage(
  writing: ImageWriting,
  width: number,
  height: number,
): Promise<Buffer> {
  if (writing === 'jpeg multi-scan') return multiScanJpeg(width, height);
  const transparent = writing === 'webp transparent';
  const image = sharp({
    create: {
      width,
      height,
      channels: transparent ? 4 : 3,
      background: { r: 51, g: 102, b: 153, alpha: transparent ? 0.5 : 1 },
    },
  });
  const sixteenBits = writing.includes('16-bit');
  const space = writing.includes('cmyk') ? 'cmyk' : sixteenBits ? 'rgb16' : 'srgb';
  const pipeline = image.toColourspace(space);
  if (writing.startsWith('jpeg')) {
    return pipeline.jpeg({ progressive: writing.endsWith('progressive') }).toBuffer();
  }
  if (writing.startsWith('png')) {
    return pipeline.png({ progressive: writing.endsWith('interlaced') }).toBuffer();
  }
  return pipeline.webp({ lossless: writing === 'webp lossless', effort: 0 }).toBuffer();
}

/**
 * A grey baseline (not progressive) JPEG whose three colours come in three scans, one after the
 * other. Decoders keep such a picture whole in memory, as they do a progressive one. Written by
 * hand: sharp always writes baseline JPEGs in one scan.
 */
function multiScanJpeg(width: number, height: number): Buffer {
  const components = [1, 2, 3];
  // One Huffman code of one bit ("0"), for "no difference" (DC) and "end of block" (AC).
  const oneCode = Buffer.concat([Buffer.from([1]), Buffer.alloc(16)]);
  const frame = Buffer.from([8, 0, 0, 0, 0, components.length]);
  frame.writeUInt16BE(height, 1);
  frame.writeUInt16BE(width, 3);
  const bits = Math.ceil(width / 8) * Math.ceil(height / 8) * 2;
  const scan = Buffer.alloc(Math.ceil(bits / 8));
  if (bits % 8 !== 0) scan[scan.length - 1] = 0xff >> (bits % 8);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSegment(0xdb, Buffer.concat([Buffer.from([0]), Buffer.alloc(64, 16)])),
    jpegSegment(
      0xc0,
      Buffer.concat([frame, ...components.map((id) => Buffer.from([id, 0x11, 0]))]),
    ),
    jpegSegment(0xc4, Buffer.concat([Buffer.from([0x00]), oneCode])),
    jpegSegment(0xc4, Buffer.concat([Buffer.from([0x10]), oneCode])),
    ...components.flatMap((id) => [jpegSegment(0xda, Buffer.from([1, id, 0, 0, 63, 0])), scan]),
    Buffer.from([0xff, 0xd9]),
  ]);
}
