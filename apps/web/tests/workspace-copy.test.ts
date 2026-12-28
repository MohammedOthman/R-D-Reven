import { describe, expect, it } from 'vitest';
import { createTranslator } from 'next-intl';
import en from '../messages/en.json';
import ar from '../messages/ar.json';
import { tomorrowIn } from '@/src/lib/format/tomorrow';
import { formatAmount } from '@/src/lib/format/amount';

const NAMESPACES = [
  'initiatives',
  'reviews',
  'evidenceOutcomes',
  'commandCenter',
  'visual',
  'pilot',
  'nav',
] as const;

function strings(value: unknown, path: string): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  return Object.entries(value as object).flatMap(([key, child]) =>
    strings(child, `${path}.${key}`),
  );
}

describe('workspace copy', () => {
  it('uses none of the internal words docs/COPY.md replaces', () => {
    const internal =
      /\(s\)|available transitions|disposition|snapshot|immutable|governed|provenance/i;
    const found = NAMESPACES.flatMap((name) => strings(en[name], name)).filter(([, text]) =>
      internal.test(text),
    );
    expect(found).toEqual([]);
    const arabic = NAMESPACES.flatMap((name) => strings(ar[name], name)).filter(([, text]) =>
      /\(ات\)|لقطة|محكومة|الانتقالات/.test(text),
    );
    expect(arabic).toEqual([]);
  });

  it('gives Arabic counts all six plural forms', () => {
    const plurals = NAMESPACES.flatMap((name) => strings(ar[name], name)).filter(([, text]) =>
      text.includes(', plural,'),
    );
    expect(plurals.length).toBeGreaterThan(0);
    for (const [path, text] of plurals) {
      for (const form of ['zero', 'one', 'two', 'few', 'many', 'other']) {
        expect(text, path).toContain(`${form} {`);
      }
    }
  });

  it('reads naturally for each count', () => {
    const t = createTranslator({ locale: 'ar', messages: ar, namespace: 'reviews' });
    const say = (count: number) => t('completeBlockedDecisions', { count });
    expect(say(1)).toBe('قرار واحد بانتظار الاعتماد');
    expect(say(2)).toBe('قراران بانتظار الاعتماد');
    expect(say(3)).toMatch(/قرارات بانتظار الاعتماد$/);
    expect(say(11)).toMatch(/قرارًا بانتظار الاعتماد$/);
  });
});

describe('formatAmount', () => {
  it('keeps every digit the API sent', () => {
    expect(formatAmount('1250000.5', 'en')).toBe('1,250,000.5');
    expect(formatAmount('99999999999999.1234', 'en')).toBe('99,999,999,999,999.1234');
    expect(formatAmount('0', 'en')).toBe('0');
  });
  it('uses the reader’s number format, and leaves text alone', () => {
    expect(formatAmount('1250', 'ar')).toBe(new Intl.NumberFormat('ar').format(1250));
    expect(formatAmount('about ten', 'en')).toBe('about ten');
  });
});

describe('tomorrowIn', () => {
  it('follows the organization’s calendar, not the reader’s', () => {
    const now = new Date('2026-12-31T22:00:00Z');
    expect(tomorrowIn('Asia/Riyadh', now)).toBe('2027-01-02');
    expect(tomorrowIn('America/New_York', now)).toBe('2027-01-01');
    expect(tomorrowIn('not/a-zone', now)).toBe('2027-01-01');
  });
});
