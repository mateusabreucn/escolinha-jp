import { describe, expect, it } from 'vitest';
import { csvCell, csvRow, CSV_BOM } from './audit.csv.js';

describe('csvCell', () => {
  it('always quotes and doubles inner quotes', () => {
    expect(csvCell('Ana "Aninha" Souza')).toBe('"Ana ""Aninha"" Souza"');
  });

  it('keeps the separator, newlines and carriage returns inside the quotes', () => {
    expect(csvCell('a;b\nc')).toBe('"a;b\nc"');
  });

  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\tx', '\rx'])(
    'neutralises a cell starting with %j so a spreadsheet never runs it',
    (value) => {
      expect(csvCell(value)).toBe(`"'${value}"`);
    },
  );

  it('neutralises a formula that tries to hide behind the quote handling', () => {
    expect(csvCell('=HYPERLINK("http://evil";"x")')).toBe(`"'=HYPERLINK(""http://evil"";""x"")"`);
  });

  it('writes null and undefined as an empty cell', () => {
    expect(csvCell(null)).toBe('""');
    expect(csvCell(undefined)).toBe('""');
  });

  it('leaves ordinary text and later symbols alone', () => {
    expect(csvCell('Ana = 1')).toBe('"Ana = 1"');
  });
});

describe('csvRow', () => {
  it('joins cells with ";" (the pt-BR Excel list separator) and ends with CRLF', () => {
    expect(csvRow(['a', 'b'])).toBe('"a";"b"\r\n');
  });

  it('exposes the UTF-8 byte order mark', () => {
    expect(CSV_BOM).toBe('﻿');
  });
});
