import audit from '@/messages/api-errors-ar/audit.json';
import commercial from '@/messages/api-errors-ar/commercial.json';
import common from '@/messages/api-errors-ar/common.json';
import ecosystem from '@/messages/api-errors-ar/ecosystem.json';
import evidence from '@/messages/api-errors-ar/evidence.json';
import execution from '@/messages/api-errors-ar/execution.json';
import identity from '@/messages/api-errors-ar/identity.json';
import portfolio from '@/messages/api-errors-ar/portfolio.json';
import type { ApiErrorBody } from './error';

/** Arabic for every `reason` the API gives. English is the API's own `message`. */
export const ARABIC_API_ERRORS: Record<string, string> = {
  ...audit,
  ...common,
  ...commercial,
  ...ecosystem,
  ...evidence,
  ...execution,
  ...identity,
  ...portfolio,
};

/**
 * A param may hold one enum value or a comma-separated list of ids, such as
 * the fields still to fill in. A list is translated only when every item is a
 * known term: a company name can contain a comma too.
 */
function translateParam(value: string, term: (value: string) => string): string {
  const items = value.split(', ');
  const words = items.map(term);
  return words.every((word, i) => word !== items[i]) ? words.join('، ') : value;
}

/**
 * What to tell the person, or null when the API's answer explains nothing they
 * could act on. `term` translates an enum value or a field id used as a param,
 * and returns anything else unchanged.
 */
export function describeApiError(
  body: Pick<ApiErrorBody, 'message' | 'reason' | 'params'>,
  locale: string,
  term: (value: string) => string = (value) => value,
): string | null {
  if (!body.reason) return null;
  if (locale !== 'ar') return body.message;
  const template = ARABIC_API_ERRORS[body.reason];
  if (!template) return null;
  return template.replace(/\{(\w+)\}/g, (gap, name: string) => {
    const value = body.params?.[name];
    return value === undefined ? gap : translateParam(String(value), term);
  });
}
