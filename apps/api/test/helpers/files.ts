import { randomBytes } from 'node:crypto';

/** Smallest valid files of each type, built in code so no binary fixture lives in the repo. */
export const fixtures = {
  pdf: (padding = 0) =>
    Buffer.concat([
      Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n'),
      Buffer.alloc(padding, 0x20),
      Buffer.from('\ntrailer << /Root 1 0 R >>\n%%EOF\n'),
    ]),
  png: () =>
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=',
      'base64',
    ),
  jpeg: () =>
    Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
      Buffer.from('JFIF\0'),
      Buffer.alloc(64, 0),
      Buffer.from([0xff, 0xd9]),
    ]),
  html: () => Buffer.from('<!doctype html><html><body><script>alert(1)</script></body></html>'),
  random: (size: number) => randomBytes(size),
};

export interface MultipartRequest {
  payload: Buffer;
  headers: Record<string, string>;
}

/** One file part in a multipart/form-data body, as a browser would send it. */
export function multipartFile(
  filename: string,
  content: Buffer,
  contentType = 'application/octet-stream',
): MultipartRequest {
  const boundary = `----escolinha${randomBytes(8).toString('hex')}`;
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
        `Content-Type: ${contentType}\r\n\r\n`,
    ),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return {
    payload,
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

/** A text field or a file in a multipart/form-data body. */
export type FormPart =
  | { name: string; value: string; contentType?: string }
  | { name: string; filename: string; content: Buffer; contentType?: string };

/** A multipart/form-data body with several parts, in order, as a browser's FormData sends it. */
export function multipartForm(parts: FormPart[]): MultipartRequest {
  const boundary = `----escolinha${randomBytes(8).toString('hex')}`;
  const chunks: Buffer[] = [];
  for (const part of parts) {
    if ('filename' in part) {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\n` +
            `Content-Disposition: form-data; name="${part.name}"; filename="${part.filename}"\r\n` +
            `Content-Type: ${part.contentType ?? 'application/octet-stream'}\r\n\r\n`,
        ),
        part.content,
        Buffer.from('\r\n'),
      );
    } else {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\n` +
            `Content-Disposition: form-data; name="${part.name}"\r\n` +
            (part.contentType ? `Content-Type: ${part.contentType}\r\n` : '') +
            `\r\n${part.value}\r\n`,
        ),
      );
    }
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    payload: Buffer.concat(chunks),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}
