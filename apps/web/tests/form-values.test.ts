import { describe, expect, it } from 'vitest';
import { parseNumber } from '@/src/lib/format/parse-number';
import {
  conditionValueToInput,
  parseConditionValue,
} from '@/src/lib/commercial-rules/condition-value';
import { dayRange } from '@/src/lib/audit/day-range';

describe('parseNumber', () => {
  it.each([
    ['1200', 1200],
    ['1,200', 1200],
    ['١٬٢٠٠', 1200],
    ['١٢٫٥', 12.5],
    ['-3.5', -3.5],
    ['0', 0],
  ])('reads %s', (input, expected) => expect(parseNumber(input)).toBe(expected));

  it.each(['', 'abc', '10%', '1,2', '1.2.3', 'Infinity', '1e9'])('refuses %j', (input) =>
    expect(parseNumber(input)).toBeNull(),
  );
});

describe('rule condition values', () => {
  it('gives each value the type the rule will compare', () => {
    expect(parseConditionValue('eq', '100')).toBe(100);
    expect(parseConditionValue('eq', 'true')).toBe(true);
    expect(parseConditionValue('eq', 'KSA')).toBe('KSA');
    expect(parseConditionValue('eq', '"100"')).toBe('100');
    expect(parseConditionValue('gte', '1,000')).toBe(1000);
    expect(parseConditionValue('in', 'KSA، 5')).toEqual(['KSA', 5]);
    expect(parseConditionValue('contains', '100')).toBe('100');
  });

  it('reports a value the operator could never match', () => {
    expect(parseConditionValue('gt', 'abc')).toBeUndefined();
    expect(parseConditionValue('in', ' , ')).toBeUndefined();
  });

  it.each([
    ['eq', 100],
    ['eq', '100'],
    ['eq', true],
    ['ne', 'true'],
    ['in', ['a', '5', 5, false]],
    ['contains', '100'],
    ['lt', 12.5],
    ['eq', ''],
    ['in', ['1,200', 'Riyadh, SA', 'KSA', 'say "hi"']],
    ['contains', ' LLC'],
    ['contains', '"x"'],
  ] as const)('keeps the type of an untouched %s %j', (operator, value) => {
    expect(parseConditionValue(operator, conditionValueToInput(operator, value))).toEqual(value);
  });
});

describe('dayRange', () => {
  it('covers both chosen days in full, in the organization time zone', () => {
    expect(dayRange({ from: '2026-12-23', to: '2026-12-23' }, 'Asia/Riyadh')).toEqual({
      from: '2026-12-22T21:00:00.000Z',
      to: '2026-12-23T20:59:59.999Z',
    });
  });

  it('handles the day clocks change', () => {
    // New York moved from UTC-5 to UTC-4 at 02:00 on 8 March 2026: a 23-hour day.
    expect(dayRange({ from: '2026-03-08', to: '2026-03-08' }, 'America/New_York')).toEqual({
      from: '2026-03-08T05:00:00.000Z',
      to: '2026-03-09T03:59:59.999Z',
    });
  });

  it('handles clocks that change at midnight itself', () => {
    // Santiago went from 23:59 straight to 01:00: the day starts at 01:00 (UTC-3).
    expect(dayRange({ from: '2026-09-06' }, 'America/Santiago').from).toBe(
      '2026-09-06T04:00:00.000Z',
    );
    expect(dayRange({ from: '2026-04-24' }, 'Africa/Cairo').from).toBe('2026-04-23T22:00:00.000Z');
  });

  it('reads an unusable time zone as UTC', () => {
    expect(dayRange({ from: '2026-12-23' }, 'Riyadh').from).toBe('2026-12-23T00:00:00.000Z');
  });

  it('leaves an open end open', () => {
    expect(dayRange({}, 'Asia/Riyadh')).toEqual({ from: undefined, to: undefined });
  });
});
