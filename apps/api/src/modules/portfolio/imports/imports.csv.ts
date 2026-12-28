import { parse } from 'csv-parse/sync';
import { UnprocessableEntityException } from '@nestjs/common';
import { withReason } from '../../../common/reason';

export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
}

/**
 * Excel's plain "CSV" option on an Arabic Windows machine writes
 * Windows-1256. Decoded as UTF-8 every Arabic letter becomes the same
 * replacement character, which would be saved as the partner's name. The
 * encoding can't be told apart from other single-byte ones, so ask for UTF-8
 * instead of guessing. UTF-16 is read when it is little-endian and marked,
 * which is the only kind Excel writes. A NUL means it was unmarked UTF-16, or
 * not text at all.
 */
function decode(buffer: Buffer): string {
  const encoding = buffer[0] === 0xff && buffer[1] === 0xfe ? 'utf-16le' : 'utf-8';
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(buffer);
    if (!text.includes('\0')) return text;
  } catch {
    // Reported below.
  }
  throw new UnprocessableEntityException(
    withReason(
      'portfolio.importEncoding',
      'This file is not saved as UTF-8. In Excel, choose "CSV UTF-8 (Comma delimited)" and upload it again.',
    ),
  );
}

const DELIMITERS = [',', ';', '\t'] as const;

/**
 * Excel writes semicolons where the comma is the decimal separator, and tabs
 * from "Unicode Text". The header line settles it: whichever separator appears
 * there most, outside quotes. The comma wins a tie, as the format's own.
 */
function detectDelimiter(text: string): string {
  const counts = new Map<string, number>(DELIMITERS.map((delimiter) => [delimiter, 0]));
  let quoted = false;
  let started = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    if (!quoted && (char === '\n' || char === '\r')) {
      if (started) break;
      continue;
    }
    started = true;
    const count = counts.get(char);
    if (!quoted && count !== undefined) counts.set(char, count + 1);
  }
  return DELIMITERS.reduce((best, next) => (counts.get(next)! > counts.get(best)! ? next : best));
}

/**
 * A hand-rolled `split(',')` breaks on any real-world export (Excel/CRM CSVs
 * routinely quote fields containing commas) — `csv-parse` handles quoting,
 * embedded newlines and escaping correctly. Each row is then keyed by the
 * header row, which is exactly the source-column-name mapping IMP-03 needs.
 */
export function parseCsv(buffer: Buffer): ParsedCsv {
  const text = decode(buffer);
  let records: string[][];
  try {
    records = parse(text, {
      delimiter: detectDelimiter(text),
      skip_empty_lines: true,
      trim: true,
    });
  } catch {
    throw new UnprocessableEntityException(
      withReason(
        'portfolio.importUnreadable',
        'Could not read this file as CSV. Check that every row has the same number of columns.',
      ),
    );
  }

  const [headers, ...rows] = records;
  if (!headers || rows.length === 0) {
    throw new UnprocessableEntityException(
      withReason('portfolio.importEmpty', 'This file has no data rows.'),
    );
  }
  if (headers.some((header) => !header)) {
    throw new UnprocessableEntityException(
      withReason(
        'portfolio.importHeaderMissing',
        'Every column needs a name in the first row of the file.',
      ),
    );
  }
  // Rows are keyed by header, so a repeated one would silently drop a column.
  const repeated = headers.find((header, index) => headers.indexOf(header) !== index);
  if (repeated !== undefined) {
    throw new UnprocessableEntityException(
      withReason(
        'portfolio.importHeaderRepeated',
        `Two columns in this file are named "${repeated}". Rename one and upload it again.`,
        { header: repeated },
      ),
    );
  }

  return {
    headers,
    rows: rows.map((row) => Object.fromEntries(headers.map((h, i) => [h, row[i] ?? '']))),
  };
}
