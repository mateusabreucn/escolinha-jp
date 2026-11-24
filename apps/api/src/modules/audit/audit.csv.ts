/** The UTF-8 byte order mark: without it Excel opens the file in a legacy code page and breaks accents. */
export const CSV_BOM = '﻿';

/** Cells starting with one of these are read by spreadsheets as a formula (CSV injection). */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * One CSV cell: always quoted, inner quotes doubled, and a leading formula character neutralised
 * with a `'` prefix so Excel and Sheets show the text instead of running it.
 */
export function csvCell(value: unknown): string {
  const text =
    value === null || value === undefined
      ? ''
      : typeof value === 'string'
        ? value
        : JSON.stringify(value);
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

/**
 * One CSV row, ending in CRLF. The separator is `;`: Excel with a pt-BR locale uses it as the list
 * separator and would put a comma-separated file in a single column.
 */
export function csvRow(cells: readonly unknown[]): string {
  return `${cells.map(csvCell).join(';')}\r\n`;
}
