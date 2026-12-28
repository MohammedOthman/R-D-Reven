// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const messagesDir = resolve(here, '../messages');

function load(name: 'en' | 'ar'): Record<string, unknown> {
  return JSON.parse(readFileSync(resolve(messagesDir, `${name}.json`), 'utf8')) as Record<
    string,
    unknown
  >;
}

function flatten(value: unknown, prefix = ''): Record<string, string> {
  if (typeof value === 'string') return { [prefix]: value };
  if (!value || typeof value !== 'object') return {};
  return Object.entries(value as Record<string, unknown>).reduce<Record<string, string>>(
    (all, [key, child]) => ({
      ...all,
      ...flatten(child, prefix ? `${prefix}.${key}` : key),
    }),
    {},
  );
}

const BANNED_WORDS = [
  'leverage',
  'seamless',
  'robust',
  'powerful',
  'utilize',
  'utilise',
  'empower',
  'streamline',
  'best-in-class',
  'world-class',
  'cutting-edge',
  'end-to-end',
  'solution',
  'very',
  'really',
  'simply',
  'just',
];

/** The left column of the table in docs/COPY.md: words for the code, not for readers. */
const INTERNAL_TERMS = [
  'available transition',
  'disposition',
  'snapshot',
  'immutable',
  'provenance',
  'object type',
  'object id',
  'governed',
  'node',
  'edge',
  'cluster',
  'similarity',
  'idf',
  'cosine',
  'pagerank',
  'commit import',
];

/** Whole words, so "adjust" is not "just" and "knowledge" is not "edge". */
const mentions = (text: string, terms: string[]) =>
  terms.filter((term) => new RegExp(`(?<![\\w-])${term}s?(?![\\w-])`, 'i').test(text));

/** An exact match does the same job as the form it stands in for. */
const EXACT: Record<string, string> = { one: '=1', two: '=2' };

/** Every `{name, plural, …}` in a message, with the forms it offers. */
function plurals(message: string): { name: string; forms: string[] }[] {
  return [...message.matchAll(/\{\s*(\w+)\s*,\s*plural\s*,/g)].map((start) => {
    const forms: string[] = [];
    let depth = 1;
    let word = '';
    for (const char of message.slice(start.index + start[0].length)) {
      if (char === '{') {
        if (depth === 1) forms.push(word.trim());
        depth += 1;
        word = '';
      } else if (char === '}') {
        depth -= 1;
        word = '';
        if (depth === 0) break;
      } else word += char;
    }
    return { name: start[1]!, forms };
  });
}

describe('translated copy', () => {
  const en = flatten(load('en'));
  const ar = flatten(load('ar'));

  it('has the same keys in English and Arabic', () => {
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
  });

  it('has no empty strings', () => {
    for (const [key, value] of Object.entries(en)) {
      expect(value.trim(), `en.${key}`).not.toBe('');
    }
    for (const [key, value] of Object.entries(ar)) {
      expect(value.trim(), `ar.${key}`).not.toBe('');
    }
  });

  /** `key: what is wrong`, so a failure names the line to fix. */
  const problems = (messages: Record<string, string>, find: (text: string) => string[]) =>
    Object.entries(messages).flatMap(([key, text]) => find(text).map((what) => `${key}: ${what}`));

  it('avoids empty B2B filler in English', () => {
    expect(problems(en, (text) => mentions(text, BANNED_WORDS))).toEqual([]);
  });

  it('keeps the words of the code out of the interface', () => {
    expect(problems(en, (text) => mentions(text, INTERNAL_TERMS))).toEqual([]);
  });

  it('counts with plural forms, never "(s)"', () => {
    const lazy = (text: string) => text.match(/\w+\(s\)/g) ?? [];
    expect(problems(en, lazy)).toEqual([]);
    expect(problems(ar, lazy)).toEqual([]);
  });

  // Arabic says one, two, three to ten, eleven to ninety-nine and a hundred
  // each in its own way. Zero may fall back to "other".
  it.each([
    ['en', en, ['one', 'other']],
    ['ar', ar, ['one', 'two', 'few', 'many', 'other']],
  ] as const)('gives every plural in %s the forms that language needs', (_, messages, needed) => {
    expect(
      problems(messages, (text) =>
        plurals(text).flatMap(({ name, forms }) =>
          needed
            .filter((form) => !forms.includes(form) && !forms.includes(EXACT[form] ?? form))
            .map((form) => `${name} has no "${form}"`),
        ),
      ),
    ).toEqual([]);
  });

  // "الشركاء: 5" names what is counted first and needs no plural.
  it('inflects or labels in Arabic whatever English counts', () => {
    const uninflected = (key: string) => {
      const arabic = ar[key]!;
      const inflected = plurals(arabic).map(({ name }) => name);
      return plurals(en[key]!)
        .map(({ name }) => name)
        .filter((name) => !inflected.includes(name) && !arabic.includes(`: {${name}}`));
    };
    expect(
      Object.keys(en).flatMap((key) => uninflected(key).map((name) => `${key}: ${name}`)),
    ).toEqual([]);
  });

  it('keeps the Ecosystem surface in both locales', () => {
    expect(en['nav.ecosystem']).toBeTruthy();
    expect(ar['nav.ecosystem']).toBeTruthy();
    expect(en['ecosystem.emptyTitle']).toBeTruthy();
    expect(ar['ecosystem.emptyTitle']).toBeTruthy();
  });

  it('does not use the old internal state-machine labels', () => {
    expect(en['partnerships.relationship.moveToLabel']).not.toBe('Available transitions');
    expect(en['initiatives.availableTransitionsLabel']).not.toBe('Available transitions');
  });
});
