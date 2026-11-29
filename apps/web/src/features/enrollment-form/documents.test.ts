import { describe, expect, it } from 'vitest';
import {
  MAX_ENROLLMENT_FILES,
  attachmentsProblem,
  fileProblem,
  type AttachedFile,
} from './documents';

const MB = 1024 * 1024;

function file(name: string, type: string, bytes = 1024): File {
  return new File([new Uint8Array(bytes)], name, { type });
}

function attached(count: number, bytes = 1024): AttachedFile[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `file-${index}`,
    documentTypeId: 'type-1',
    file: file(`doc-${index}.pdf`, 'application/pdf', bytes),
  }));
}

describe('fileProblem', () => {
  it.each([
    ['a PDF', file('a.pdf', 'application/pdf')],
    ['a JPEG', file('a.jpg', 'image/jpeg')],
    ['a PNG', file('a.png', 'image/png')],
    ['a WEBP', file('a.webp', 'image/webp')],
    ['a file of exactly 10 MB', file('a.pdf', 'application/pdf', 10 * MB)],
  ])('accepts %s', (_name, candidate) => {
    expect(fileProblem(candidate)).toBeNull();
  });

  it('refuses a type outside the list, in pt-BR', () => {
    expect(fileProblem(file('a.docx', 'application/msword'))).toBe(
      'a.docx: envie um arquivo PDF, JPEG, PNG ou WEBP.',
    );
  });

  it('refuses a file over 10 MB, in pt-BR', () => {
    expect(fileProblem(file('big.pdf', 'application/pdf', 10 * MB + 1))).toBe(
      'big.pdf: o arquivo passa do limite de 10 MB.',
    );
  });
});

describe('attachmentsProblem', () => {
  it('accepts up to 6 files', () => {
    expect(MAX_ENROLLMENT_FILES).toBe(6);
    expect(attachmentsProblem(attached(6))).toBeNull();
  });

  it('refuses a seventh file, in pt-BR', () => {
    expect(attachmentsProblem(attached(7))).toBe('Envie no máximo 6 arquivos.');
  });

  it('refuses more than 30 MB in total, in pt-BR', () => {
    expect(attachmentsProblem(attached(4, 8 * MB))).toBe(
      'Os arquivos passam do limite de 30 MB no total.',
    );
  });
});
