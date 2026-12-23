import { parse } from 'csv-parse/sync';
import { UnprocessableEntityException } from '@nestjs/common';

export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
}

/**
 * Excel's plain "CSV" option on an Arabic Windows machine writes
 * Windows-1256. Decoded as UTF-8 every Arabic letter becomes the same
 * replacement character, which would be saved as the partner's name. The
 * encoding can't be told apart from other single-byte ones, so ask for UTF-8
 * instead of guessing. UTF-16 announces itself and csv-parse handles it.
 */
function assertReadableEncoding(buffer: Buffer): void {
  const isUtf16 =
    (buffer[0] === 0xff && buffer[1] === 0xfe) || (buffer[0] === 0xfe && buffer[1] === 0xff);
  if (isUtf16) return;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new UnprocessableEntityException(
      'This file is not saved as UTF-8. In Excel, choose "CSV UTF-8 (Comma delimited)" and upload it again.',
    );
  }
}

/**
 * A hand-rolled `split(',')` breaks on any real-world export (Excel/CRM CSVs
 * routinely quote fields containing commas) — `csv-parse` handles quoting,
 * embedded newlines and escaping correctly. `columns: true` uses the header
 * row as keys, which is exactly the source-column-name mapping IMP-03 needs.
 */
export function parseCsv(buffer: Buffer): ParsedCsv {
  assertReadableEncoding(buffer);
  let records: Record<string, string>[];
  try {
    records = parse(buffer, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      bom: true,
    }) as Record<string, string>[];
  } catch {
    throw new UnprocessableEntityException(
      'Could not parse this file as CSV. Check for malformed rows or an inconsistent column count.',
    );
  }

  const [firstRow] = records;
  if (!firstRow) {
    throw new UnprocessableEntityException('This file has no data rows.');
  }

  const headers = Object.keys(firstRow);
  if (headers.length === 0 || headers.some((h) => !h)) {
    throw new UnprocessableEntityException('This file has no usable header row.');
  }

  return { headers, rows: records };
}
