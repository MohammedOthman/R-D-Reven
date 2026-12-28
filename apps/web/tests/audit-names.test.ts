import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../messages/en.json';
import ar from '../messages/ar.json';

const API_SRC = join(__dirname, '../../api/src');
const sources = readdirSync(API_SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts'))
  .map((file) => readFileSync(join(API_SRC, file), 'utf8'));

/** Every string inside the `action:` / `objectType:` of a recordAuditEvent call, ternaries included. */
function recorded(property: 'action' | 'objectType'): string[] {
  const found = new Set<string>();
  for (const source of sources) {
    for (const call of source.split('recordAuditEvent(').slice(1)) {
      const value = new RegExp(`\\b${property}:([\\s\\S]*?),\\n`).exec(call)?.[1] ?? '';
      for (const [, name] of value.matchAll(/'(\w+)'/g)) found.add(name!);
    }
  }
  return [...found];
}

describe('names in the audit trail', () => {
  it.each([
    ['actions', recorded('action'), /_/],
    ['records', recorded('objectType'), /^[A-Z]/],
  ] as const)('has words for all %s the API records', (group, names, shape) => {
    const known = names.filter((name) => shape.test(name));
    expect(known.length).toBeGreaterThan(15);
    for (const messages of [en, ar]) {
      expect(known.filter((name) => !(name in messages.audit[group]))).toEqual([]);
    }
  });
});
