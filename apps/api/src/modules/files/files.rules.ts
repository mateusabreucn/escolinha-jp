import {
  JUSTIFICATION_ATTACHMENT_MAX_BYTES,
  JUSTIFICATION_ATTACHMENT_TYPES,
} from '@escolinha/shared';
import type { fileKindEnum } from '../../db/schema/enums.js';

export type FileKind = (typeof fileKindEnum.enumValues)[number];

/** MIME types the API ever stores, as `file-type` reports them from the content. */
export type AllowedType = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';

export interface KindRule {
  maxBytes: number;
  /** Detected from the content (`file-type`), never from the client's name or declared type. */
  allowedTypes: readonly AllowedType[];
}

const MB = 1024 * 1024;

const DOCUMENT: KindRule = {
  maxBytes: 10 * MB,
  allowedTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
};
const PHOTO: KindRule = {
  maxBytes: 5 * MB,
  allowedTypes: ['image/jpeg', 'image/png', 'image/webp'],
};

/**
 * An image for the public site (M9-D8): JPEG, PNG or WEBP by content, never SVG. The API
 * re-encodes it (`processPublicImage`) before it reaches the public bucket.
 */
const SITE_IMAGE: KindRule = {
  maxBytes: 5 * MB,
  allowedTypes: ['image/jpeg', 'image/png', 'image/webp'],
};

/** A training written as a PDF (M5-D15): PDF only, by content. */
const TRAINING_PDF: KindRule = {
  maxBytes: 10 * MB,
  allowedTypes: ['application/pdf'],
};

/** A justification's attachment, such as a medical certificate (M6-D14): the limits the panel shows. */
const JUSTIFICATION: KindRule = {
  maxBytes: JUSTIFICATION_ATTACHMENT_MAX_BYTES,
  allowedTypes: JUSTIFICATION_ATTACHMENT_TYPES,
};

/** The blank travel authorization term, uploaded by management (M7-D11): PDF only. */
const AUTHORIZATION_TEMPLATE: KindRule = {
  maxBytes: DOCUMENT.maxBytes,
  allowedTypes: ['application/pdf'],
};

/** The signed travel authorization (M7-D11): documents' cap, no WEBP. */
const TRAVEL_AUTHORIZATION: KindRule = {
  maxBytes: DOCUMENT.maxBytes,
  allowedTypes: ['application/pdf', 'image/jpeg', 'image/png'],
};

/** The largest limit of any kind: the multipart parser's own cap sits just above it. */
export const MAX_UPLOAD_BYTES = Math.max(
  DOCUMENT.maxBytes,
  PHOTO.maxBytes,
  SITE_IMAGE.maxBytes,
  TRAINING_PDF.maxBytes,
  JUSTIFICATION.maxBytes,
  AUTHORIZATION_TEMPLATE.maxBytes,
  TRAVEL_AUTHORIZATION.maxBytes,
);

/** Size limit and type allowlist per kind (M4-D5). */
export function ruleFor(kind: FileKind): KindRule {
  switch (kind) {
    case 'enrollment_document':
    case 'athlete_document':
      return DOCUMENT;
    case 'athlete_photo':
    case 'post_image':
      return PHOTO;
    case 'site_image':
      return SITE_IMAGE;
    case 'attendance_justification':
      return JUSTIFICATION;
    case 'training_pdf':
      return TRAINING_PDF;
    case 'event_authorization_template':
      return AUTHORIZATION_TEMPLATE;
    case 'travel_authorization':
      return TRAVEL_AUTHORIZATION;
  }
}

/**
 * What storage keeps of an uploaded image: `clean`, the picture encoded again without any metadata
 * (no place, no camera, upright), or `original`, the received bytes.
 */
export type ImageHandling = 'clean' | 'original';

/**
 * The choice for every kind (DEV-357), one line each on purpose: a new kind does not compile until
 * someone decides whether its images may keep the place where they were taken.
 */
const IMAGE_HANDLING = {
  // Photos other people open.
  post_image: 'clean',
  athlete_photo: 'clean',
  attendance_justification: 'clean',
  // Cleaned on its own path (`storePublicImage`): `storeUpload` refuses this kind.
  site_image: 'clean',
  // Evidence: the file as the family sent it.
  enrollment_document: 'original',
  athlete_document: 'original',
  travel_authorization: 'original',
  // PDF only: these kinds take no image.
  training_pdf: 'original',
  event_authorization_template: 'original',
} as const satisfies Record<FileKind, ImageHandling>;

/** The kinds `storeUpload` takes: stored as received. */
export type OriginalKind = {
  [K in FileKind]: (typeof IMAGE_HANDLING)[K] extends 'original' ? K : never;
}[FileKind];
/** The kinds `prepareUpload` takes: an image is stored re-encoded (`site_image` has its own path). */
export type CleanKind = Exclude<FileKind, OriginalKind | 'site_image'>;

export function imageHandling(kind: FileKind): ImageHandling {
  return IMAGE_HANDLING[kind];
}

const TYPE_LABELS: Record<AllowedType, string> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
  'image/webp': 'WEBP',
};

const EXTENSIONS: Record<AllowedType, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function isAllowedType(rule: KindRule, mime: string | undefined): mime is AllowedType {
  return mime !== undefined && (rule.allowedTypes as readonly string[]).includes(mime);
}

/** pt-BR, for the `file_too_large` body. */
export function tooLargeMessage(rule: KindRule): string {
  return `O arquivo passa do limite de ${rule.maxBytes / MB} MB.`;
}

const MEGAPIXEL = 1_000_000;
const megapixels = new Intl.NumberFormat('pt-BR', {
  maximumFractionDigits: 1,
  // 40,000,001 pixels are over 40 megapixels: never "são 40 e o limite é 40".
  roundingMode: 'ceil',
});

/** pt-BR, for the `file_too_large` body of an image with more pixels than the API can decode. */
export function tooManyPixelsMessage(pixels: number, limit: number): string {
  return (
    `A foto tem pixels demais: são ${megapixels.format(pixels / MEGAPIXEL)} megapixels e o limite ` +
    `para este tipo de arquivo é ${megapixels.format(limit / MEGAPIXEL)}. ` +
    'Diminua a resolução na câmera do celular ou envie uma cópia menor da foto.'
  );
}

/** pt-BR, for the 400 `file_type_not_allowed` body: "PDF, JPEG, PNG ou WEBP". */
export function typeNotAllowedMessage(rule: KindRule): string {
  const labels = rule.allowedTypes.map((type) => TYPE_LABELS[type]);
  const list =
    labels.length > 1 ? `${labels.slice(0, -1).join(', ')} ou ${labels.at(-1)}` : labels.join('');
  return `Tipo de arquivo não permitido. Envie um arquivo ${list}.`;
}

const NAME_MAX_LENGTH = 200;
const FALLBACK_NAME = 'arquivo';
/** C0 and C1 control characters and DEL (NUL cannot even be stored in Postgres text). */
function isControl(char: string): boolean {
  const code = char.charCodeAt(0);
  return code <= 0x1f || (code >= 0x7f && code <= 0x9f);
}

function replaceControls(value: string, replacement: string): string {
  return Array.from(value, (char) => (isControl(char) ? replacement : char)).join('');
}

/**
 * The client's file name as kept in `files.original_name`, for display only: the last path
 * segment, without control characters, trimmed, at most 200 characters. Never used as a key.
 */
export function storedName(name: string): string {
  const base = name.split(/[/\\]/).at(-1) ?? '';
  const clean = replaceControls(base, '').trim().slice(0, NAME_MAX_LENGTH);
  return clean === '' || clean === '.' || clean === '..' ? FALLBACK_NAME : clean;
}

/** Characters RFC 5987 lets through unencoded in `filename*` (attr-char). */
const ATTR_CHAR = /[A-Za-z0-9!#$&+\-.^_`|~]/;

function encodeRfc5987(value: string): string {
  return Array.from(new TextEncoder().encode(value), (byte) => {
    const char = String.fromCharCode(byte);
    return byte < 0x80 && ATTR_CHAR.test(char)
      ? char
      : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }).join('');
}

/**
 * `Content-Disposition` for a stored file. Always `inline`: the panel opens files in a new tab and
 * the browser's viewer offers the download (Mateus, 2026-11-28). Safe because only PDF, JPEG, PNG
 * and WEBP detected from the content are ever stored, and `sendFile` adds `nosniff`.
 *
 * The name is the stored one with the extension of the detected type (a PNG uploaded as
 * `foto.pdf` is named `foto.png`). Characters that could end the quoted string or split the
 * header become `_`; `filename` is an ASCII fallback and `filename*` carries the UTF-8 name.
 */
export function contentDisposition(name: string, mime: string): string {
  const extension = Object.hasOwn(EXTENSIONS, mime) ? EXTENSIONS[mime as AllowedType] : 'bin';
  const safe = replaceControls(name, '_').replace(/["\\;:/]/g, '_');
  const base = safe.replace(/\.[^.]*$/, '').trim() || FALLBACK_NAME;
  const full = `${base}.${extension}`;
  const ascii = full
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '_');
  return `inline; filename="${ascii}"; filename*=UTF-8''${encodeRfc5987(full)}`;
}
