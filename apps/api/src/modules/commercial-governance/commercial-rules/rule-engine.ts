import { UnprocessableEntityException } from '@nestjs/common';
import { withReason } from '../../../common/reason';

// RULE-01: "approved condition/operator catalog" — a fixed, small,
// explainable set, deliberately not arbitrary code, so evaluation stays
// safe and RULE-04's "explain rule evaluation as inputs, conditions,
// result and version" stays reproducible.
export const RULE_OPERATORS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'contains'] as const;
export type RuleOperator = (typeof RULE_OPERATORS)[number];

// Testing evaluates every condition against every case in one synchronous
// pass and stores a trace of each, so the product of these two limits bounds
// both the time the API is blocked and the size of the stored result.
export const MAX_RULE_CONDITIONS = 50;
export const MAX_RULE_TEST_CASES = 50;

export interface RuleCondition {
  field: string;
  operator: RuleOperator;
  value: unknown;
}

export interface RuleDefinition {
  combinator: 'AND' | 'OR';
  conditions: RuleCondition[];
}

export interface ConditionTrace {
  field: string;
  operator: RuleOperator;
  expected: unknown;
  actual: unknown;
  passed: boolean;
}

export interface RuleEvaluationResult {
  result: boolean;
  trace: ConditionTrace[];
}

/** RULE-01: "invalid/ambiguous conditions rejected" — validated once, at creation/edit time, not re-validated on every evaluation. */
export function assertValidDefinition(definition: unknown): asserts definition is RuleDefinition {
  if (typeof definition !== 'object' || definition === null) {
    throw new UnprocessableEntityException(
      withReason('commercial.ruleShape', 'A rule needs conditions and a way to combine them.'),
    );
  }
  const { combinator, conditions } = definition as Record<string, unknown>;
  if (combinator !== 'AND' && combinator !== 'OR') {
    throw new UnprocessableEntityException(
      withReason(
        'commercial.ruleCombinator',
        'Choose whether a rule needs all of its conditions or any of them.',
      ),
    );
  }
  if (!Array.isArray(conditions) || conditions.length === 0) {
    throw new UnprocessableEntityException(
      withReason('commercial.ruleEmpty', 'A rule needs at least one condition.'),
    );
  }
  if (conditions.length > MAX_RULE_CONDITIONS) {
    throw new UnprocessableEntityException(
      withReason(
        'commercial.ruleTooLong',
        `A rule can have at most ${MAX_RULE_CONDITIONS} conditions.`,
        { limit: MAX_RULE_CONDITIONS },
      ),
    );
  }
  for (const condition of conditions) {
    if (typeof condition !== 'object' || condition === null) {
      throw new UnprocessableEntityException(
        withReason(
          'commercial.conditionShape',
          'Each condition needs a field, a comparison and a value.',
        ),
      );
    }
    const { field, operator, value } = condition as Record<string, unknown>;
    if (typeof field !== 'string' || !field.trim()) {
      throw new UnprocessableEntityException(
        withReason('commercial.conditionField', 'Each condition needs a field name.'),
      );
    }
    if (!RULE_OPERATORS.includes(operator as RuleOperator)) {
      throw new UnprocessableEntityException(
        withReason(
          'commercial.conditionOperator',
          `"${String(operator)}" is not a comparison a rule can use. Use one of: ${RULE_OPERATORS.join(', ')}.`,
          { operator: String(operator), allowed: RULE_OPERATORS.join(', ') },
        ),
      );
    }
    assertComparableValue(operator as RuleOperator, value);
  }
}

const isScalar = (value: unknown) =>
  typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value);

/**
 * A value the operator can never match (`gt "1000"`, or the null a browser
 * sends for NaN) would make the rule silently refuse everyone.
 */
function assertComparableValue(operator: RuleOperator, value: unknown): void {
  switch (operator) {
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte':
      if (!Number.isFinite(value)) {
        throw new UnprocessableEntityException(
          withReason(
            'commercial.conditionNumber',
            `"${operator}" needs a number to compare with.`,
            { operator },
          ),
        );
      }
      return;
    case 'in':
      if (!Array.isArray(value) || value.length === 0 || !value.every(isScalar)) {
        throw new UnprocessableEntityException(
          withReason('commercial.conditionList', '"in" needs a list with at least one value.'),
        );
      }
      return;
    case 'contains':
      if (typeof value !== 'string' || value === '') {
        throw new UnprocessableEntityException(
          withReason('commercial.conditionText', '"contains" needs text to look for.'),
        );
      }
      return;
    case 'eq':
    case 'ne':
      if (!isScalar(value)) {
        throw new UnprocessableEntityException(
          withReason('commercial.conditionValue', 'Each condition needs a value to compare with.'),
        );
      }
  }
}

function evaluateCondition(
  condition: RuleCondition,
  input: Record<string, unknown>,
): ConditionTrace {
  const actual = input[condition.field];
  let passed: boolean;
  switch (condition.operator) {
    case 'eq':
      passed = actual === condition.value;
      break;
    case 'ne':
      passed = actual !== condition.value;
      break;
    case 'gt':
      passed =
        typeof actual === 'number' &&
        typeof condition.value === 'number' &&
        actual > condition.value;
      break;
    case 'gte':
      passed =
        typeof actual === 'number' &&
        typeof condition.value === 'number' &&
        actual >= condition.value;
      break;
    case 'lt':
      passed =
        typeof actual === 'number' &&
        typeof condition.value === 'number' &&
        actual < condition.value;
      break;
    case 'lte':
      passed =
        typeof actual === 'number' &&
        typeof condition.value === 'number' &&
        actual <= condition.value;
      break;
    case 'in':
      passed = Array.isArray(condition.value) && condition.value.includes(actual);
      break;
    case 'contains':
      passed =
        typeof actual === 'string' &&
        typeof condition.value === 'string' &&
        actual.includes(condition.value);
      break;
  }
  return {
    field: condition.field,
    operator: condition.operator,
    expected: condition.value,
    actual,
    passed,
  };
}

/** RULE-04: "explain rule evaluation as inputs, conditions, result and version" — `trace` is that explanation. */
export function evaluateRule(
  definition: RuleDefinition,
  input: Record<string, unknown>,
): RuleEvaluationResult {
  const trace = definition.conditions.map((condition) => evaluateCondition(condition, input));
  const result =
    definition.combinator === 'AND' ? trace.every((t) => t.passed) : trace.some((t) => t.passed);
  return { result, trace };
}
