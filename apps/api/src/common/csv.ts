// Shared by CSV Import's error-file download and every Authorized CSV
// Export endpoint (PRD §2.2: "Exports apply the same row and field
// policies as the initiating user"). Hand-rolled rather than a dependency:
// writing needs quoting plus the two spreadsheet rules below, nothing more.

/** Without a byte order mark Excel guesses a legacy encoding and garbles Arabic. */
const UTF8_BOM = '\ufeff';

export function csvEscape(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * Spreadsheets run a cell that starts with one of these as a formula. Names
 * and objectives are typed by users or imported from other companies' files,
 * so an export can carry someone else's `=HYPERLINK(...)`. A leading
 * apostrophe makes the cell text. Plain numbers are left as numbers.
 */
function neutralizeFormula(value: string): string {
  return /^[=+\-@\t\r]/.test(value) && !/^[+-]?\d+(\.\d+)?$/.test(value) ? `'${value}` : value;
}

export function toCsv(headers: string[], rows: (string | null | undefined)[][]): string {
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) {
    lines.push(row.map((value) => csvEscape(neutralizeFormula(value ?? ''))).join(','));
  }
  return UTF8_BOM + lines.join('\n');
}

/**
 * The rejected-rows file is meant to be corrected and imported again, so its
 * cells must match the upload exactly: quoted, never prefixed.
 */
export function toReimportableCsv(headers: string[], rows: string[][]): string {
  return UTF8_BOM + [headers, ...rows].map((row) => row.map(csvEscape).join(',')).join('\n');
}
