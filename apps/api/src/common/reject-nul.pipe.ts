import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';
import { withReason } from './reason';

/**
 * PostgreSQL cannot store U+0000 in text or JSON, so one in a request would
 * otherwise fail in the database as a 500. Checked here for every body, query
 * and route parameter, rather than field by field.
 */
@Injectable()
export class RejectNulPipe implements PipeTransform {
  transform(value: unknown): unknown {
    if (!containsNul(value)) return value;
    const fields =
      value && typeof value === 'object'
        ? Object.entries(value).filter((entry) => containsNul(entry))
        : [];
    throw new BadRequestException({
      ...withReason(
        'common.unsupportedCharacter',
        "The text contains a character that can't be saved. Remove it and try again.",
      ),
      field_errors: fields.map(([field]) => ({ field, code: 'unsupportedCharacter' })),
    });
  }
}

/** A loop, not recursion: the nesting depth is the caller's choice. */
function containsNul(value: unknown): boolean {
  const pending = [value];
  while (pending.length > 0) {
    const next = pending.pop();
    if (typeof next === 'string') {
      if (next.includes('\0')) return true;
    } else if (next && typeof next === 'object') {
      for (const [key, child] of Object.entries(next)) pending.push(key, child);
    }
  }
  return false;
}
