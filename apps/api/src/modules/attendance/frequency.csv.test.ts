import { describe, expect, it } from 'vitest';
import { csvDocument, textCell } from './frequency.csv.js';

describe('textCell: spreadsheet formula injection', () => {
  it.each(['=1+1', '+55 64', '-2', '@SUM(A1)', '\tx', '\rx'])('neutralizes %j', (value) => {
    expect(textCell(value).startsWith("'")).toBe(true);
  });

  it.each(['Maria', 'Zélia Conceição', 'Sub-14', '—'])('keeps %j as it is', (value) => {
    expect(textCell(value)).toBe(value);
  });
});

describe('csvDocument', () => {
  it('starts with a BOM, separates with semicolons and ends lines with CRLF', () => {
    const csv = Buffer.from(
      csvDocument([
        ['Atleta', 'Frequência'],
        ['Ana', '87%'],
      ]),
      'utf8',
    );
    expect([...csv.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(csv.subarray(3).toString('utf8')).toBe('Atleta;Frequência\r\nAna;87%\r\n');
  });

  it('quotes cells holding a separator, a quote or a line break', () => {
    const csv = csvDocument([['a;b', 'say "hi"', 'one\ntwo', 'plain']]);
    expect(csv.slice(1)).toBe('"a;b";"say ""hi""";"one\ntwo";plain\r\n');
  });
});
