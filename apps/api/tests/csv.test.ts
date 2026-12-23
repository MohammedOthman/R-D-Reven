import { describe, expect, it } from 'vitest';
import { csvEscape, toCsv, toReimportableCsv } from '../src/common/csv';

describe('csvEscape', () => {
  it('leaves plain values untouched', () => {
    expect(csvEscape('Globex Consolidated')).toBe('Globex Consolidated');
  });

  it('quotes and escapes a value containing a comma', () => {
    expect(csvEscape('Acme, Inc.')).toBe('"Acme, Inc."');
  });

  it('quotes and doubles embedded quotes', () => {
    expect(csvEscape('Say "hello"')).toBe('"Say ""hello"""');
  });

  it('quotes a value containing a newline', () => {
    expect(csvEscape('line one\nline two')).toBe('"line one\nline two"');
  });
});

describe('toCsv', () => {
  it('joins a header row and data rows with commas and newlines', () => {
    const csv = toCsv(
      ['Name', 'Stage'],
      [
        ['Globex', 'ACTIVE'],
        ['Acme, Inc.', 'AT_RISK'],
      ],
    );
    expect(csv).toBe('\ufeffName,Stage\nGlobex,ACTIVE\n"Acme, Inc.",AT_RISK');
  });

  it('renders null/undefined cells as an empty string, not "null"/"undefined"', () => {
    const csv = toCsv(['A', 'B'], [[null, undefined]]);
    expect(csv).toBe('\ufeffA,B\n,');
  });

  it('produces just the header row for an empty data set', () => {
    expect(toCsv(['A', 'B'], [])).toBe('\ufeffA,B');
  });

  it('turns cells a spreadsheet would run as a formula into text, and leaves numbers alone', () => {
    const cells = [
      '=HYPERLINK("http://evil","x")',
      '+cmd|calc',
      '-1+1',
      '@SUM(A1)',
      '\tx',
      '-12.5',
    ];
    expect(
      toCsv(
        ['v'],
        cells.map((cell) => [cell]),
      )
        .split('\n')
        .slice(1),
    ).toEqual([
      '"\'=HYPERLINK(""http://evil"",""x"")"',
      "'+cmd|calc",
      "'-1+1",
      "'@SUM(A1)",
      "'\tx",
      '-12.5',
    ]);
  });

  it('quotes a lone carriage return', () => {
    expect(toCsv(['v'], [['a\rb']])).toBe('\ufeffv\n"a\rb"');
  });
});

describe('toReimportableCsv', () => {
  it('keeps every cell exactly as uploaded so the corrected file can go back in', () => {
    expect(toReimportableCsv(['Name', 'Phone'], [['شركة', '+966 5']])).toBe(
      '\ufeffName,Phone\nشركة,+966 5',
    );
  });
});
