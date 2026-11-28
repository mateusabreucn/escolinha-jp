import { describe, expect, it } from 'vitest';
import { contentDisposition, ruleFor, storedName } from './files.rules.js';

const MB = 1024 * 1024;

describe('ruleFor', () => {
  it.each(['enrollment_document', 'athlete_document'] as const)(
    'allows PDF, JPEG, PNG and WEBP up to 10 MB for %s',
    (kind) => {
      expect(ruleFor(kind)).toEqual({
        maxBytes: 10 * MB,
        allowedTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
      });
    },
  );

  it('allows JPEG, PNG and WEBP up to 5 MB for a photo', () => {
    expect(ruleFor('athlete_photo')).toEqual({
      maxBytes: 5 * MB,
      allowedTypes: ['image/jpeg', 'image/png', 'image/webp'],
    });
  });

  it('has no rule for site images yet', () => {
    expect(() => ruleFor('site_image')).toThrow(/site_image/);
  });
});

describe('storedName', () => {
  it.each([
    ['Certidão de nascimento.pdf', 'Certidão de nascimento.pdf'],
    ['../../etc/passwd.pdf', 'passwd.pdf'],
    ['C:\\Users\\mae\\rg.png', 'rg.png'],
    ['  espaços.pdf  ', 'espaços.pdf'],
    ['nul\u0000and\u001fcontrol\u007f.pdf', 'nulandcontrol.pdf'],
    ['', 'arquivo'],
    ['../', 'arquivo'],
  ])('turns %j into %j', (input, expected) => {
    expect(storedName(input)).toBe(expected);
  });

  it('keeps at most 200 characters', () => {
    expect(storedName(`${'a'.repeat(300)}.pdf`)).toHaveLength(200);
  });
});

describe('contentDisposition', () => {
  it('gives an ASCII fallback and the UTF-8 name', () => {
    expect(contentDisposition('attachment', 'Certidão de nascimento.pdf', 'application/pdf')).toBe(
      `attachment; filename="Certidao de nascimento.pdf"; filename*=UTF-8''Certid%C3%A3o%20de%20nascimento.pdf`,
    );
  });

  it('replaces the client extension with the one of the detected type', () => {
    expect(contentDisposition('inline', 'foto.pdf', 'image/png')).toBe(
      `inline; filename="foto.png"; filename*=UTF-8''foto.png`,
    );
    expect(contentDisposition('inline', 'foto', 'image/jpeg')).toBe(
      `inline; filename="foto.jpg"; filename*=UTF-8''foto.jpg`,
    );
  });

  it('strips quotes, backslashes, semicolons and line breaks so the header cannot be split', () => {
    const header = contentDisposition('attachment', 'a"b\\c;d\r\nX-Evil: 1.pdf', 'application/pdf');
    expect(header).toBe(
      `attachment; filename="a_b_c_d__X-Evil_ 1.pdf"; filename*=UTF-8''a_b_c_d__X-Evil_%201.pdf`,
    );
    expect(header).not.toMatch(/[\r\n]/);
  });

  it('names an empty base "arquivo"', () => {
    expect(contentDisposition('attachment', '.pdf', 'application/pdf')).toBe(
      `attachment; filename="arquivo.pdf"; filename*=UTF-8''arquivo.pdf`,
    );
  });

  it('percent-encodes characters RFC 5987 does not allow raw', () => {
    expect(contentDisposition('attachment', "mãe's (cópia)*.pdf", 'application/pdf')).toBe(
      `attachment; filename="mae's (copia)*.pdf"; filename*=UTF-8''m%C3%A3e%27s%20%28c%C3%B3pia%29%2A.pdf`,
    );
  });
});
