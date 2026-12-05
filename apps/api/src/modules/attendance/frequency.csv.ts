// CSV for spreadsheets (M6-D20): UTF-8 with a BOM (so Excel reads the accents), `;` between cells
// (the list separator of pt-BR Excel) and CRLF between lines.

/** U+FEFF: the bytes EF BB BF once the reply encodes it as UTF-8. */
const BOM = '\uFEFF';

/** First characters a spreadsheet takes as the start of a formula (CSV injection, OWASP). */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * A cell holding user data (names): one that a spreadsheet would run as a formula gets a leading
 * apostrophe, so it is shown as text.
 */
export function textCell(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

function quoted(cell: string): string {
  return /[;"\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
}

/** The whole file, to send as `text/csv; charset=utf-8`. Pass user text through `textCell` first. */
export function csvDocument(lines: readonly (readonly string[])[]): string {
  return BOM + lines.map((cells) => `${cells.map(quoted).join(';')}\r\n`).join('');
}
