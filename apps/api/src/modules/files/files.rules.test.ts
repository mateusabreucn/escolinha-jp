import { describe, expect, it } from 'vitest';
import { fileKindEnum } from '../../db/schema/enums.js';
import { contentDisposition, imageHandling, ruleFor, storedName } from './files.rules.js';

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

  it('allows JPEG, PNG and WEBP up to 5 MB for a post image (M8-D6)', () => {
    expect(ruleFor('post_image')).toEqual({
      maxBytes: 5 * MB,
      allowedTypes: ['image/jpeg', 'image/png', 'image/webp'],
    });
  });

  it('allows only PDF up to 10 MB for a training PDF (M5-D15)', () => {
    expect(ruleFor('training_pdf')).toEqual({
      maxBytes: 10 * MB,
      allowedTypes: ['application/pdf'],
    });
  });

  it('allows JPEG, PNG and WEBP up to 5 MB for a site image (M9-D8)', () => {
    expect(ruleFor('site_image')).toEqual({
      maxBytes: 5 * MB,
      allowedTypes: ['image/jpeg', 'image/png', 'image/webp'],
    });
  });

  it('allows PDF, JPEG and PNG up to 10 MB for a justification attachment (M6-D14)', () => {
    expect(ruleFor('attendance_justification')).toEqual({
      maxBytes: 10 * MB,
      allowedTypes: ['application/pdf', 'image/jpeg', 'image/png'],
    });
  });

  it('allows only PDF up to 10 MB for a travel authorization template (M7-D11)', () => {
    expect(ruleFor('event_authorization_template')).toEqual({
      maxBytes: 10 * MB,
      allowedTypes: ['application/pdf'],
    });
  });

  it('allows PDF, JPEG and PNG up to 10 MB for a signed travel authorization (M7-D11)', () => {
    expect(ruleFor('travel_authorization')).toEqual({
      maxBytes: 10 * MB,
      allowedTypes: ['application/pdf', 'image/jpeg', 'image/png'],
    });
  });
});

describe('imageHandling (DEV-357)', () => {
  it('says for every kind what happens to an image: photos are cleaned, evidence is not', () => {
    // A new kind fails here (and in the type check) until someone decides for it.
    expect(
      Object.fromEntries(fileKindEnum.enumValues.map((kind) => [kind, imageHandling(kind)])),
    ).toEqual({
      post_image: 'clean',
      athlete_photo: 'clean',
      attendance_justification: 'clean',
      site_image: 'clean',
      enrollment_document: 'original',
      athlete_document: 'original',
      travel_authorization: 'original',
      training_pdf: 'original',
      event_authorization_template: 'original',
    });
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
  it('is always inline, with an ASCII fallback and the UTF-8 name', () => {
    expect(contentDisposition('Certidão de nascimento.pdf', 'application/pdf')).toBe(
      `inline; filename="Certidao de nascimento.pdf"; filename*=UTF-8''Certid%C3%A3o%20de%20nascimento.pdf`,
    );
  });

  it('replaces the client extension with the one of the detected type', () => {
    expect(contentDisposition('foto.pdf', 'image/png')).toBe(
      `inline; filename="foto.png"; filename*=UTF-8''foto.png`,
    );
    expect(contentDisposition('foto', 'image/jpeg')).toBe(
      `inline; filename="foto.jpg"; filename*=UTF-8''foto.jpg`,
    );
  });

  it('strips quotes, backslashes, semicolons and line breaks so the header cannot be split', () => {
    const header = contentDisposition('a"b\\c;d\r\nX-Evil: 1.pdf', 'application/pdf');
    expect(header).toBe(
      `inline; filename="a_b_c_d__X-Evil_ 1.pdf"; filename*=UTF-8''a_b_c_d__X-Evil_%201.pdf`,
    );
    expect(header).not.toMatch(/[\r\n]/);
  });

  it('names an empty base "arquivo"', () => {
    expect(contentDisposition('.pdf', 'application/pdf')).toBe(
      `inline; filename="arquivo.pdf"; filename*=UTF-8''arquivo.pdf`,
    );
  });

  it('percent-encodes characters RFC 5987 does not allow raw', () => {
    expect(contentDisposition("mãe's (cópia)*.pdf", 'application/pdf')).toBe(
      `inline; filename="mae's (copia)*.pdf"; filename*=UTF-8''m%C3%A3e%27s%20%28c%C3%B3pia%29%2A.pdf`,
    );
  });
});
