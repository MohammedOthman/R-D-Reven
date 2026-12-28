import { describe, expect, it } from 'vitest';
import { parseCsv } from '../src/modules/portfolio/imports/imports.csv';

const parse = (text: string) => parseCsv(Buffer.from(text));
const reason = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return (error as { response: { reason: string; params?: object } }).response;
  }
  return undefined;
};

describe('parseCsv', () => {
  const expected = {
    headers: ['Company', 'Domains', 'Tier'],
    rows: [
      { Company: 'Acme, Inc', Domains: '', Tier: 'Gold' },
      { Company: 'Globex; Co', Domains: 'a.com', Tier: '' },
    ],
  };

  it.each([
    ['commas', ',', '\n'],
    ['semicolons', ';', '\r\n'],
    ['tabs', '\t', '\r\n'],
  ])('reads a file separated by %s', (_name, d, eol) => {
    const lines = [
      ['Company', 'Domains', 'Tier'],
      ['"Acme, Inc"', '', 'Gold'],
      ['"Globex; Co"', 'a.com', ''],
    ].map((cells) => cells.join(d));
    expect(parse(lines.join(eol) + eol)).toEqual(expected);
  });

  it('ignores separators inside quoted headers, and blank lines above them', () => {
    expect(parse('\r\n"Name, legal, full";Tier\r\nAcme;Gold').headers).toEqual([
      'Name, legal, full',
      'Tier',
    ]);
  });

  it('reads one column', () => {
    expect(parse('Company\nAcme\n').rows).toEqual([{ Company: 'Acme' }]);
  });

  it('reads Arabic from UTF-8 and from the UTF-16 Excel writes', () => {
    const text = '\ufeffالشركة\tالفئة\r\nشركة النور\tذهبي\r\n';
    const rows = [{ الشركة: 'شركة النور', الفئة: 'ذهبي' }];
    expect(parse(text).rows).toEqual(rows);
    expect(parseCsv(Buffer.from(text, 'utf16le')).rows).toEqual(rows);
  });

  it('refuses a repeated header by name', () => {
    expect(reason(() => parse('Name,Tier,Name\na,b,c\n'))).toMatchObject({
      reason: 'portfolio.importHeaderRepeated',
      params: { header: 'Name' },
    });
  });

  it.each([
    ['an unnamed column', 'Name,\na,b\n', 'portfolio.importHeaderMissing'],
    ['no rows', 'Name,Tier\n', 'portfolio.importEmpty'],
    ['nothing at all', '', 'portfolio.importEmpty'],
    ['a short row', 'Name,Tier\na\n', 'portfolio.importUnreadable'],
    ['a NUL', 'Name\na\0b\n', 'portfolio.importEncoding'],
  ])('refuses a file with %s', (_name, text, expectedReason) => {
    expect(reason(() => parse(text))?.reason).toBe(expectedReason);
  });

  it('refuses Windows-1256', () => {
    const bytes = Buffer.concat([Buffer.from('Name\n'), Buffer.from([0xd4, 0xd1, 0xdf, 0xc9])]);
    expect(reason(() => parseCsv(bytes))?.reason).toBe('portfolio.importEncoding');
  });
});
