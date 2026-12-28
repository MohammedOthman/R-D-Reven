import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARABIC_API_ERRORS, describeApiError } from '@/src/lib/api/translate-error';

const API_SRC = join(__dirname, '../../api/src');
const sources = readdirSync(API_SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts') && file !== 'common/reason.ts')
  .map((file) => readFileSync(join(API_SRC, file), 'utf8'))
  .join('\n');
const given = new Set(
  [...sources.matchAll(/withReason\(\s*['"]([\w.]+)['"]|reason: ['"](\w+\.\w+)['"]/g)].map(
    (match) => (match[1] ?? match[2])!,
  ),
);

describe('Arabic API errors', () => {
  it('covers every reason the API gives, and nothing it no longer gives', () => {
    expect([...given].filter((reason) => !ARABIC_API_ERRORS[reason])).toEqual([]);
    expect(Object.keys(ARABIC_API_ERRORS).filter((reason) => !given.has(reason))).toEqual([]);
  });

  it('is written in Arabic', () => {
    const latin = Object.entries(ARABIC_API_ERRORS).filter(
      ([, text]) => !/[\u0600-\u06ff]/.test(text),
    );
    expect(latin).toEqual([]);
  });
});

describe('describeApiError', () => {
  const body = {
    message: 'Everyone assigned here must be an active member of this organization.',
    reason: 'common.inactiveMember',
  };

  it('gives English readers the API sentence and Arabic readers its translation', () => {
    expect(describeApiError(body, 'en')).toBe(body.message);
    expect(describeApiError(body, 'ar')).toBe(ARABIC_API_ERRORS['common.inactiveMember']);
  });

  it('never shows an Arabic reader an English sentence', () => {
    expect(describeApiError({ ...body, reason: 'common.unheardOf' }, 'ar')).toBeNull();
    expect(describeApiError({ message: 'x' }, 'ar')).toBeNull();
  });

  it('translates a list of field ids one by one, and leaves names with a comma alone', () => {
    const terms: Record<string, string> = { health: 'الحالة', nextReviewAt: 'موعد المراجعة' };
    const term = (value: string) => terms[value] ?? value;
    const missing = {
      message: 'Fill in these fields first: health, next review date.',
      reason: 'portfolio.fieldsMissing',
    };
    expect(
      describeApiError({ ...missing, params: { fields: 'health, nextReviewAt' } }, 'ar', term),
    ).toContain('الحالة، موعد المراجعة');
    expect(describeApiError({ ...missing, params: { fields: 'health' } }, 'ar', term)).toContain(
      'الحالة',
    );
    expect(
      describeApiError(
        {
          message: 'x',
          reason: 'portfolio.duplicatePartner',
          params: { name: 'Health, health' },
        },
        'ar',
        term,
      ),
    ).toContain('«Health, health»');
  });
});
