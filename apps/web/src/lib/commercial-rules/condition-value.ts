import { parseNumber } from '../format/parse-number';
import type { RuleOperator } from './types';

type Scalar = string | number | boolean;

const NUMERIC_OPERATORS: RuleOperator[] = ['gt', 'gte', 'lt', 'lte'];

// Quotes mark text exactly as written; a quote inside is doubled, as in CSV.
const QUOTED = /^"((?:[^"]|"")*)"$/;
const LIST_ITEM = /\s*(?:"(?:[^"]|"")*"|[^,،]+)\s*/g;

const unquote = (text: string) => QUOTED.exec(text)?.[1]?.replace(/""/g, '"');
const quote = (text: string) => `"${text.replace(/"/g, '""')}"`;

/** `100` is a number and `true` is yes/no, because that is what a rule compares against. Quotes keep either as text. */
function parseScalar(raw: string): Scalar {
  const text = raw.trim();
  const quoted = unquote(text);
  if (quoted !== undefined) return quoted;
  if (text === 'true') return true;
  if (text === 'false') return false;
  return parseNumber(text) ?? text;
}

/** Returns undefined when the operator could never match what was typed. */
export function parseConditionValue(operator: RuleOperator, raw: string): unknown {
  if (NUMERIC_OPERATORS.includes(operator)) return parseNumber(raw) ?? undefined;
  if (operator === 'in') {
    const parts = (raw.match(LIST_ITEM) ?? []).filter((part) => part.trim());
    return parts.length > 0 ? parts.map(parseScalar) : undefined;
  }
  if (operator === 'contains') return (unquote(raw.trim()) ?? raw.trim()) || undefined;
  return raw.trim() ? parseScalar(raw) : undefined;
}

/** The inverse of `parseConditionValue`: saving a condition nobody touched must not change it. */
export function conditionValueToInput(operator: RuleOperator, value: unknown): string {
  const toInput = (item: unknown, inList = false) => {
    if (typeof item !== 'string') return String(item ?? '');
    // `contains` always compares text, so only quotes and edge spaces matter there.
    const readBack =
      operator === 'contains' ? (unquote(item.trim()) ?? item.trim()) : parseScalar(item);
    return readBack !== item || item === '' || (inList && /[,،"]/.test(item)) ? quote(item) : item;
  };
  if (Array.isArray(value)) return value.map((item) => toInput(item, true)).join(', ');
  return toInput(value);
}
