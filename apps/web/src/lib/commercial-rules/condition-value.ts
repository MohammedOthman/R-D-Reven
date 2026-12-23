import { parseNumber } from '../format/parse-number';
import type { RuleOperator } from './types';

type Scalar = string | number | boolean;

const NUMERIC_OPERATORS: RuleOperator[] = ['gt', 'gte', 'lt', 'lte'];

/** `100` is a number and `true` is yes/no, because that is what a rule compares against. Quotes keep either as text. */
function parseScalar(raw: string): Scalar {
  const text = raw.trim();
  const quoted = /^"(.*)"$/.exec(text);
  if (quoted) return quoted[1]!;
  if (text === 'true') return true;
  if (text === 'false') return false;
  return parseNumber(text) ?? text;
}

/** Returns undefined when the operator could never match what was typed. */
export function parseConditionValue(operator: RuleOperator, raw: string): unknown {
  if (NUMERIC_OPERATORS.includes(operator)) return parseNumber(raw) ?? undefined;
  if (operator === 'in') {
    const parts = raw.split(/[,،]/).filter((part) => part.trim());
    return parts.length > 0 ? parts.map(parseScalar) : undefined;
  }
  if (operator === 'contains') return raw.trim() || undefined;
  return raw.trim() ? parseScalar(raw) : undefined;
}

/** The inverse of `parseConditionValue`: saving a condition nobody touched must not change its type. */
export function conditionValueToInput(operator: RuleOperator, value: unknown): string {
  const toInput = (item: unknown) =>
    typeof item === 'string' && parseScalar(item) !== item ? `"${item}"` : String(item ?? '');
  if (Array.isArray(value)) return value.map(toInput).join(', ');
  return operator === 'contains' ? String(value ?? '') : toInput(value);
}
