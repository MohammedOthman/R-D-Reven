import { BadRequestException } from '@nestjs/common';
import { withReason } from './reason';

/** PostgreSQL text cannot hold a NUL or half a surrogate pair; the query would fail as a 500. */
const UNSTORABLE = /[\0\p{Surrogate}]/u;
/** Far deeper than anything the app sends, far shallower than what overflows a recursive reader. */
const MAX_DEPTH = 40;

function assertStorable(text: string): void {
  if (UNSTORABLE.test(text)) {
    throw new BadRequestException(
      withReason(
        'common.unreadableText',
        "This contains a character that can't be saved. Remove it and try again.",
      ),
    );
  }
}

/**
 * Refuses, for every route at once, input no route can use: text the database
 * cannot store, a query parameter given twice (it arrives as a list where one
 * value is expected), and a body that is not a JSON object.
 */
export function assertReadableRequest(request: {
  params?: unknown;
  query?: unknown;
  body?: unknown;
}): void {
  for (const value of Object.values(request.params ?? {})) assertStorable(String(value));
  for (const [name, value] of Object.entries(request.query ?? {})) {
    assertStorable(name);
    if (typeof value !== 'string') {
      throw new BadRequestException(
        withReason('common.repeatedParameter', 'The same filter was given more than once.'),
      );
    }
    assertStorable(value);
  }

  const { body } = request;
  if (body === undefined || body === null || Buffer.isBuffer(body)) return;
  const malformed = () =>
    new BadRequestException(withReason('common.malformedBody', "This request can't be read."));
  if (typeof body !== 'object' || Array.isArray(body)) throw malformed();
  const pending: [value: unknown, depth: number][] = [[body, 0]];
  for (let next = pending.pop(); next; next = pending.pop()) {
    const [value, depth] = next;
    if (typeof value === 'string') assertStorable(value);
    if (typeof value !== 'object' || value === null) continue;
    if (depth >= MAX_DEPTH) throw malformed();
    for (const [key, child] of Object.entries(value)) {
      assertStorable(key);
      pending.push([child, depth + 1]);
    }
  }
}
